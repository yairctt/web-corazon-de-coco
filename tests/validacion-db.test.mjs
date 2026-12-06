// Reglas de validación en la base de datos DEV (migración 20261206000100_validacion_campos.sql):
// 1. Las funciones SQL aceptan y rechazan lo mismo que src/js/comun/validacion.mjs (sobre texto ya limpio).
// 2. Los CHECK de pedidos y pedido_items rechazan lo que escriba el panel (o cualquiera con permisos) fuera de regla.
// 3. crear_pedido_web() rechaza datos inválidos aunque alguien se salte /api/pedido.
// Limpian lo que crean.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { proyecto } from "../scripts/lib/entorno.mjs";
import {
  validarNombre, validarTelefono, validarCorreo, validarDireccion, validarColonia, validarDedicatoria, validarCambios,
} from "../src/js/comun/validacion.mjs";
import { mensajeErrorBase, MENSAJES_CHECK } from "../src/admin/lib/errores.js";

const dev = proyecto("dev");
const servicio = createClient(dev.url, dev.secret, { auth: { persistSession: false } });
const MARCA = `Prueba Reglas ${crypto.randomUUID().slice(0, 6).replace(/\d/g, (d) => "ghijklmnop"[d])}`;
const LUNES = "2030-01-07";
let reb;

const sql = async (fn, t) => {
  const { data, error } = await servicio.rpc(fn, { t });
  assert.equal(error, null, `${fn}: ${error && error.message}`);
  return data;
};
// El JS acepta un texto ya limpio tal cual (sin cambiarlo) <=> la función SQL lo acepta
const aceptaJs = (r, entrada) => r.error === null && r.valor === entrada;

before(async () => {
  ({ data: reb } = await servicio.from("rebanadas").insert({ nombre: `${MARCA} Rebanada`, clave: `prueba-reglas-${crypto.randomUUID().slice(0, 6)}`, precio: 40, stock: null, publicada: true, disponible: true }).select().single());
});
after(async () => {
  await servicio.from("pedidos").delete().like("cliente", `${MARCA}%`);
  await servicio.from("rebanadas").delete().eq("id", reb.id);
});

describe("mismas reglas en JS y en SQL", () => {
  const casos = {
    nombre_valido: [validarNombre, ["Ana", "José Ñúñez", "O'Brien", "O\u2019Brien", "Ana-Luisa", "Ma. Fernanda", "Zoë Müller", "Jo", "a".repeat(60),
      "A", "a".repeat(61), "Juan123", "Ana 😀", "Ana  López", " Ana", "<b>Ana</b>", "Ana×", "李小龙", ".-", "Ana@x"]],
    telefono_valido: [validarTelefono, ["2881234567", "5512345678", "0881234567", "1881234567", "288123456", "28812345678", "288 123 4567"]],
    direccion_valida: [validarDireccion, ["Calle 5", "Av. Hidalgo 12, junto a la farmacia", "a".repeat(200), "Av 1", ".....", "a".repeat(201), "Calle  5", "<i>Calle 5</i>"]],
    colonia_escrita_valida: [(t) => { const r = validarColonia("otra", t); return { valor: r.valor.colonia, error: r.error }; },
      ["Centro", "Col. 5 de Mayo", "San José", "a".repeat(60), "12", "Centro 🏠", "a".repeat(61), "C", "Centro  Sur"]],
    dedicatoria_valida: [validarDedicatoria, ["", "¡Feliz Cumpleaños Mariana!", "Felices 15, Sofía", "Te quiero mamá (y papá) #1", "\u201CPara ti\u201D 100% amor",
      "a".repeat(40), "a".repeat(41), "Te amo ❤️", "Feliz día 🎂", "Ana ★", "Ana_x"]],
    cambios_validos: [validarCambios, ["", "En tonos lila 💜", "a".repeat(500), "a".repeat(501), "dos  espacios"]],
    correo_valido: [validarCorreo, ["ana@example.com", "ana.lopez+pastel@correo.com.mx", "a_b-c%d@sub.dominio-uno.mx", `${"a".repeat(64)}@example.com`,
      "Ana@example.com", "ana", "ana@example", ".ana@example.com", "ana.@example.com", "ana..b@example.com", "ana@-x.com", "ana@x-.com",
      "ana@example.c", "josé@example.com", "ana @example.com", `${"a".repeat(65)}@example.com`, `${"a".repeat(60)}@${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(60)}.${"e".repeat(20)}.com`]],
  };
  for (const [fn, [validar, entradas]] of Object.entries(casos)) {
    test(fn, async () => {
      for (const t of entradas) {
        assert.equal(await sql(fn, t), aceptaJs(validar(t), t), `${fn}(${JSON.stringify(t.length > 30 ? `${t.slice(0, 10)}…(${t.length})` : t)})`);
      }
    });
  }
  test("texto_limpio rechaza caracteres de control y de dirección de texto", async () => {
    for (const t of ["a\u0001b", "a\u202Eb", "a\u200Bb", "a\nb", "a\tb"]) assert.equal(await sql("texto_limpio", t), false, JSON.stringify(t));
    assert.equal(await sql("texto_seguro", "línea 1\nlínea 2"), true, "las notas del panel pueden tener saltos de línea");
    assert.equal(await sql("texto_seguro", "a\u0001b"), false);
  });
});

describe("CHECK en la tabla pedidos (también para el panel)", () => {
  const fila = (extra) => ({ cliente: `${MARCA} Ana`, fecha: LUNES, estado: "confirmado", ...extra });
  const rechaza = async (extra, regla) => {
    const { error } = await servicio.from("pedidos").insert(fila(extra));
    assert.ok(error, `debía rechazarse: ${JSON.stringify(extra).slice(0, 80)}`);
    assert.equal(error.code, "23514");
    assert.match(error.message, new RegExp(regla));
  };
  test("datos válidos se guardan", async () => {
    const { error } = await servicio.from("pedidos").insert(fila({ telefono: "2881234567", entrega: "domicilio", direccion: "Calle Hidalgo 5", colonia: "Centro", notas: "Línea 1\nLínea 2", cotizacion: { dedicatoria: "Feliz día", cambios: "rosa" } }));
    assert.equal(error, null, error && error.message);
  });
  test("nombre", async () => {
    await rechaza({ cliente: `${MARCA} 123` }, "pedidos_cliente_valido");
    await rechaza({ cliente: `${MARCA}  Ana` }, "pedidos_cliente_valido");
    await rechaza({ cliente: `${MARCA} ${"a".repeat(60)}` }, "pedidos_cliente_valido");
    await rechaza({ cliente: "<b>Ana</b>" }, "pedidos_cliente_valido");
  });
  test("correo: válido y en minúsculas, o vacío (null)", async () => {
    await rechaza({ correo: "ana@" }, "pedidos_correo_valido");
    await rechaza({ correo: "Ana@Example.com" }, "pedidos_correo_valido");
    await rechaza({ correo: " ana@example.com" }, "pedidos_correo_valido");
    await rechaza({ correo: "" }, "pedidos_correo_valido");
    const { error } = await servicio.from("pedidos").insert(fila({ correo: "ana@example.com" }));
    assert.equal(error, null);
  });
  test("motivo (no aceptar o cancelar): máximo 200, sin etiquetas", async () => {
    await rechaza({ estado: "cancelado", motivo_rechazo: "a".repeat(201) }, "pedidos_motivo_valido");
    await rechaza({ estado: "cancelado", motivo_rechazo: "<b>no</b>" }, "pedidos_motivo_valido");
  });
  test("teléfono: 10 dígitos o vacío", async () => {
    await rechaza({ telefono: "288 123 4567" }, "pedidos_telefono_valido");
    await rechaza({ telefono: "+522881234567" }, "pedidos_telefono_valido");
    await rechaza({ telefono: "" }, "pedidos_telefono_valido");
  });
  test("dirección, colonia y notas", async () => {
    await rechaza({ direccion: "C 1" }, "pedidos_direccion_valida");
    await rechaza({ direccion: "a".repeat(201) }, "pedidos_direccion_valida");
    await rechaza({ colonia: "C" }, "pedidos_colonia_valida");
    await rechaza({ notas: "a".repeat(1001) }, "pedidos_notas_validas");
    await rechaza({ notas: "<script>x</script>" }, "pedidos_notas_validas");
  });
  test("dedicatoria y cambios en la cotización", async () => {
    await rechaza({ cotizacion: { dedicatoria: "Te amo ❤️" } }, "pedidos_cotizacion_textos");
    await rechaza({ cotizacion: { dedicatoria: "a".repeat(41) } }, "pedidos_cotizacion_textos");
    await rechaza({ cotizacion: { cambios: "a".repeat(501) } }, "pedidos_cotizacion_textos");
  });
  test("rebanadas: de 1 a 20 piezas por renglón", async () => {
    const { data: p } = await servicio.from("pedidos").insert(fila({ tipo: "rebanadas" })).select("id").single();
    for (const cantidad of [0, 21, -1]) {
      const { error } = await servicio.from("pedido_items").insert({ pedido_id: p.id, rebanada_id: reb.id, nombre: reb.nombre, precio: 40, cantidad });
      assert.equal(error && error.code, "23514", `cantidad ${cantidad}`);
    }
    const { error } = await servicio.from("pedido_items").insert({ pedido_id: p.id, rebanada_id: reb.id, nombre: reb.nombre, precio: 40, cantidad: 20 });
    assert.equal(error, null);
  });
});

describe("crear_pedido_web() sin pasar por /api/pedido", () => {
  const llamar = async (extra) => {
    const p = { tipo: "rebanadas", nombre: `${MARCA} Ana`, telefono: "2881112233", fecha: LUNES, franja: "10:00-12:00", entrega: "recoger", aviso_privacidad: true, items: [{ clave: reb.clave, cantidad: 1 }], ...extra };
    const { error } = await servicio.rpc("crear_pedido_web", { p, p_ip_hash: `prueba-${crypto.randomUUID()}`, p_telefono_hash: `prueba-${crypto.randomUUID()}` });
    return error;
  };
  const casos = [
    [{ nombre: `${MARCA} 123` }, "nombre_invalido"],
    [{ nombre: ` ${MARCA}  Ana ` }, "nombre_invalido"],
    [{ telefono: "0881234567" }, "telefono_invalido"],
    [{ telefono: "28812345" }, "telefono_invalido"],
    [{ correo: "ana@" }, "correo_invalido"],
    [{ correo: "ana lopez@example.com" }, "correo_invalido"],
    [{ notas: "a".repeat(301) }, "notas_largas"],
    [{ notas: "<b>hola</b>" }, "notas_largas"],
    [{ items: [{ clave: "x", cantidad: 21 }] }, null], // se rechaza (aquí por la fecha; el CHECK y el API cubren la cantidad)
    [{ tipo: "pastel", items: undefined, cotizacion: { resumen: "Pastel", dedicatoria: "Te amo ❤️" } }, null], // la fecha llega antes que la dedicatoria
  ];
  test("rechaza con el código del campo", async () => {
    for (const [extra, codigo] of casos) {
      const e = await llamar(extra);
      assert.ok(e, `debía rechazarse: ${JSON.stringify(extra).slice(0, 80)}`);
      if (codigo) assert.equal(e.message, codigo, JSON.stringify(extra).slice(0, 80));
    }
  });
  test("domicilio: dirección y colonia escrita", async () => {
    // Para llegar a la entrega, el día tiene que estar disponible: se prueba con el primer día con horario
    const { data: dias } = await servicio.rpc("evaluar_fecha", { p_tipo: "rebanadas", p_fecha: new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date(Date.now() + 864e5)) });
    if (!dias || !dias.permitido || !dias.domicilio) return; // sin horario mañana: lo cubren las pruebas del API
    const fecha = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date(Date.now() + 864e5));
    const franja = dias.franjas[0];
    assert.equal((await llamar({ fecha, franja, entrega: "domicilio", zona_id: undefined, colonia: "Centro", direccion: "C 1" })).message, "direccion_invalida");
    assert.equal((await llamar({ fecha, franja, entrega: "domicilio", colonia: "Centro 🏠", direccion: "Calle Hidalgo 5" })).message, "colonia_invalida");
  });
});

describe("CHECK de ajustes.precios_desde (claves fijas de los tamaños)", () => {
  test("solo mini, chico, mediano, grande, extra y fiesta con números ≥ 0", async () => {
    const { data: [aj] } = await servicio.from("ajustes").select("precios_desde").eq("id", 1);
    try {
      for (const malo of [{ "Chico (10 personas)": 450 }, { mini: -1 }, { mini: "250" }, []]) {
        const { error } = await servicio.from("ajustes").update({ precios_desde: malo }).eq("id", 1);
        assert.ok(error && error.code === "23514" && /ajustes_precios_desde_validos/.test(error.message), `debía rechazarse: ${JSON.stringify(malo)}`);
      }
      const { error } = await servicio.from("ajustes").update({ precios_desde: { mini: 250, fiesta: 2500.5 } }).eq("id", 1);
      assert.equal(error, null);
    } finally {
      await servicio.from("ajustes").update({ precios_desde: aj.precios_desde }).eq("id", 1);
    }
  });
});

describe("CHECK en zonas_entrega (misma regla que pedidos.colonia)", () => {
  test("rechaza nombres fuera de regla y acepta uno válido", async () => {
    for (const nombre of ["A", "a".repeat(61), `${MARCA}  Doble`, ` ${MARCA}`, `<b>${MARCA}</b>`]) {
      const { error } = await servicio.from("zonas_entrega").insert({ nombre, costo: 0, activa: false });
      assert.ok(error && error.code === "23514" && /zonas_entrega_nombre_valido/.test(error.message), `debía rechazarse: ${nombre}`);
    }
    const { data, error } = await servicio.from("zonas_entrega").insert({ nombre: `${MARCA} Zona`, costo: 0, activa: false }).select().single();
    assert.equal(error, null);
    await servicio.from("zonas_entrega").delete().eq("id", data.id);
  });
});

describe("mensajes del panel para los CHECK (23514) de cualquier tabla", () => {
  const GENERICO = "Algún dato no es válido. Revisa los campos marcados.";
  test("cada violación real tiene su mensaje en español", async () => {
    const { data: cat } = await servicio.from("categorias").select("id").limit(1).single();
    const casos = [
      ["productos_slug_check", () => servicio.from("productos").insert({ categoria_id: cat.id, slug: "Con Espacios", nombre: `${MARCA} P` })],
      ["productos_precio_desde_check", () => servicio.from("productos").insert({ categoria_id: cat.id, slug: `prueba-msj-${Date.now()}`, nombre: `${MARCA} P`, precio_desde: -1 })],
      ["promociones_check", () => servicio.from("promociones").insert({ titulo: `${MARCA} promo`, inicio: "2030-01-02T00:00:00Z", fin: "2030-01-01T00:00:00Z", activa: false })],
      ["zonas_entrega_nombre_valido", () => servicio.from("zonas_entrega").insert({ nombre: "a".repeat(61), activa: false })],
      ["zonas_entrega_costo_check", () => servicio.from("zonas_entrega").insert({ nombre: `${MARCA} Z`, costo: -5, activa: false })],
      ["ajustes_dias_anticipacion_check", () => servicio.from("ajustes").update({ dias_anticipacion: 99 }).eq("id", 1)],
      ["ajustes_whatsapp_check", () => servicio.from("ajustes").update({ whatsapp: "123" }).eq("id", 1)],
      ["rebanadas_precio_check", () => servicio.from("rebanadas").update({ precio: -1 }).eq("id", reb.id)],
      ["redirecciones_origen_check", () => servicio.from("redirecciones").insert({ origen: "sin-diagonal", destino: "/catalogo" })],
    ];
    for (const [nombre, hacer] of casos) {
      const { error } = await hacer();
      assert.ok(error && error.code === "23514", `${nombre}: debía fallar con 23514 (${error && error.message})`);
      assert.match(error.message, new RegExp(`"${nombre}"`), `nombre real de la restricción: ${error.message}`);
      const texto = mensajeErrorBase(error);
      assert.equal(texto, MENSAJES_CHECK[nombre], `${nombre}: ${texto}`);
      assert.notEqual(texto, GENERICO);
    }
  });
  test("una restricción desconocida usa el mensaje general; los pedidos anteriores explican cómo corregir", () => {
    assert.equal(mensajeErrorBase({ code: "23514", message: 'violates check constraint "otra_cosa"' }), GENERICO);
    assert.match(mensajeErrorBase({ code: "23514", message: 'violates check constraint "pedidos_colonia_valida"' }), /pedido anterior/);
  });
});
