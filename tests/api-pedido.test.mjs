// Pruebas de /api/pedido contra Supabase DEV, con las claves de prueba de Cloudflare Turnstile
// (1x… siempre aprueba, 2x… siempre rechaza). Limpian lo que crean.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { createClient } from "@supabase/supabase-js";
import { proyecto } from "../scripts/lib/entorno.mjs";

const require = createRequire(import.meta.url);
const dev = proyecto("dev");
const servicio = createClient(dev.url, dev.secret, { auth: { persistSession: false } });
const TURNSTILE_OK = "1x0000000000000000000000000000000AA";
const TURNSTILE_NO = "2x0000000000000000000000000000000AA";

process.env.SUPABASE_URL = dev.url;
process.env.SUPABASE_PUBLISHABLE_KEY = dev.publishable;
process.env.SUPABASE_SECRET_KEY = dev.secret;
process.env.TURNSTILE_SECRET_KEY = TURNSTILE_OK;
process.env.HASH_SALT = crypto.randomBytes(32).toString("base64url");
delete process.env.VERCEL_ENV;
delete process.env.VERCEL;
const pedido = require("../api/pedido.js");
// Sin avisos reales: se registran para revisarlos
const avisosEnviados = [];
pedido.avisar = async (x) => { avisosEnviados.push(x); };
// Correo "Recibimos tu pedido" al cliente: se registra (id del pedido y correo pedido)
const correosCliente = [];
pedido.avisarCliente = async (id, opciones) => { correosCliente.push({ id, ...opciones }); return { ok: true }; };

const MARCA = `Prueba Api ${crypto.randomUUID().slice(0, 6).replace(/\d/g, (d) => "ghijklmnop"[d])}`; // solo letras: es un nombre válido
const ORIGEN = "https://www.corazondcoco.com";
let ajustesOriginales, reb;
const hoyMx = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
const manana = () => new Date(Date.parse(hoyMx()) + 864e5).toISOString().slice(0, 10);

function llamar(cuerpo, { metodo = "POST", origen = ORIGEN, ip = `10.0.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` } = {}) {
  return new Promise((resolver) => {
    const res = {
      statusCode: 200, setHeader() {}, status(c) { this.statusCode = c; return this; },
      json(c) { resolver({ status: this.statusCode, cuerpo: c }); return this; },
    };
    pedido({ method: metodo, headers: { origin: origen || undefined, "x-forwarded-for": ip }, body: cuerpo }, res);
  });
}
const base = (extra = {}) => ({
  tipo: "rebanadas", nombre: `${MARCA} Ana`, telefono: `288${String(crypto.randomInt(1e6, 9e6))}1`.slice(0, 10), fecha: manana(), franja: "10:00-12:00",
  entrega: "recoger", aviso_privacidad: true, items: [{ clave: reb.clave, cantidad: 1 }], turnstile: "XXXX.DUMMY.TOKEN.XXXX", ...extra,
});

before(async () => {
  ({ data: ajustesOriginales } = await servicio.from("ajustes").select("*").eq("id", 1).single());
  // Todos los días abiertos de 08:00 a 20:00, para que "mañana" siempre sea válido
  const dia = { abre: "08:00", cierra: "20:00" };
  await servicio.from("ajustes").update({ horario: { lunes: dia, martes: dia, miercoles: dia, jueves: dia, viernes: dia, sabado: dia, domingo: dia }, cerrado: false, domicilio_activo: true }).eq("id", 1);
  ({ data: reb } = await servicio.from("rebanadas").insert({ nombre: `${MARCA} Rebanada`, clave: `prueba-api-${crypto.randomUUID().slice(0, 6)}`, precio: 55, stock: 3, publicada: true, disponible: true }).select().single());
});

after(async () => {
  await servicio.from("pedidos").delete().like("cliente", `${MARCA}%`);
  await servicio.from("rebanadas").delete().eq("id", reb.id);
  const { id, actualizado_en, ...aj } = ajustesOriginales;
  await servicio.from("ajustes").update(aj).eq("id", 1);
});

describe("/api/pedido", () => {
  test("solo POST y solo desde el sitio", async () => {
    assert.equal((await llamar(base(), { metodo: "GET" })).status, 405);
    assert.equal((await llamar(base(), { origen: "https://otro-sitio.com" })).status, 403);
    assert.equal((await llamar(base(), { origen: null })).status, 403, "sin cabecera Origin");
  });
  test("sin verificación de Turnstile no se crea nada", async () => {
    process.env.TURNSTILE_SECRET_KEY = TURNSTILE_NO;
    const r = await llamar(base());
    process.env.TURNSTILE_SECRET_KEY = TURNSTILE_OK;
    assert.equal(r.status, 403);
    assert.equal(r.cuerpo.codigo, "verificacion");
    assert.equal((await servicio.from("pedidos").select("id").like("cliente", `${MARCA}%`)).data.length, 0);
  });
  test("pedido de rebanadas: 201 con folio, token y enlace de seguimiento", async () => {
    const r = await llamar(base({ items: [{ clave: reb.clave, cantidad: 2 }] }));
    assert.equal(r.status, 201, JSON.stringify(r.cuerpo));
    assert.match(r.cuerpo.folio, /^CC-\d{4,}$/);
    assert.equal(r.cuerpo.seguimiento, `/pedido/${r.cuerpo.token}`);
    assert.equal(Number(r.cuerpo.total), 110);
    const { data } = await servicio.from("pedidos").select("origen, estado, telefono").eq("folio", r.cuerpo.folio).single();
    assert.deepEqual([data.origen, data.estado], ["web", "nuevo"]);
    const aviso = avisosEnviados.find((a) => a.folio === r.cuerpo.folio);
    assert.ok(aviso, "avisa a la dueña");
    assert.equal(aviso.tipo, "rebanadas");
    assert.ok(!JSON.stringify(aviso).includes(data.telefono), "el aviso no lleva el teléfono del cliente");
  });
  test("errores en español con el campo a revisar", async () => {
    let r = await llamar(base({ telefono: "123" }));
    assert.equal(r.status, 422);
    assert.equal(r.cuerpo.campo, "telefono");
    assert.match(r.cuerpo.mensaje, /WhatsApp/);
    r = await llamar(base({ aviso_privacidad: false }));
    assert.equal(r.cuerpo.campo, "aviso_privacidad");
    r = await llamar(base({ items: [{ clave: reb.clave, cantidad: 5 }] }));
    assert.equal(r.status, 409);
    assert.equal(r.cuerpo.codigo, "sin_existencias");
    assert.equal(r.cuerpo.clave, reb.clave, "dice qué rebanada ya no alcanza");
    r = await llamar(base({ fecha: "2020-01-01" }));
    assert.equal(r.cuerpo.campo, "fecha");
  });
  test("ignora campos de más (no se pueden fijar estado, total ni origen)", async () => {
    await servicio.from("rebanadas").update({ stock: 10 }).eq("id", reb.id);
    const r = await llamar(base({ estado: "entregado", total: 1, origen: "panel", cliente: "x", tipo: "rebanadas" }));
    assert.equal(r.status, 201, JSON.stringify(r.cuerpo));
    const { data } = await servicio.from("pedidos").select("estado, total, origen").eq("folio", r.cuerpo.folio).single();
    assert.deepEqual([data.estado, Number(data.total), data.origen], ["nuevo", 55, "web"]);
  });
  test("cuerpo demasiado grande o mal formado: 400", async () => {
    assert.equal((await llamar(base({ notas: "x".repeat(9000) }))).status, 400);
    assert.equal((await llamar(null)).status, 400);
    assert.equal((await llamar([1, 2])).status, 400);
  });
  test("límite: el 4.º pedido en una hora desde la misma conexión se rechaza", async () => {
    await servicio.from("rebanadas").update({ stock: 50 }).eq("id", reb.id);
    const ip = "10.9.9.9";
    for (let i = 0; i < 3; i++) assert.equal((await llamar(base(), { ip })).status, 201);
    const r = await llamar(base(), { ip });
    assert.equal(r.status, 429);
    assert.match(r.cuerpo.mensaje, /WhatsApp/);
  });
  test("el origen local solo se acepta fuera de producción", () => {
    assert.equal(pedido.origenPermitido("http://localhost:3000"), true);
    process.env.VERCEL_ENV = "production";
    assert.equal(pedido.origenPermitido("http://localhost:3000"), false);
    assert.equal(pedido.origenPermitido("https://www.corazondcoco.com"), true);
    delete process.env.VERCEL_ENV;
  });
});

// Datos inválidos mandados directo al API (sin pasar por el formulario): se rechazan con las mismas reglas
// del formulario (src/js/comun/validacion.mjs), con el mensaje y el campo a corregir, y no se crea nada.
describe("/api/pedido rechaza datos inválidos enviados directo", () => {
  const pastel = (cot) => base({ tipo: "pastel", items: undefined, cotizacion: { resumen: "Pastel Mediano", tamano: "Mediano", ...cot } });
  const casos = [
    ["nombre con números", { nombre: "Ana 123" }, "nombre", /solo letras/],
    ["nombre de una letra", { nombre: "A" }, "nombre", /al menos 2 letras/],
    ["nombre solo con espacios", { nombre: "     " }, "nombre", /Escribe tu nombre/],
    ["nombre de más de 60", { nombre: "A".repeat(61) }, "nombre", /60/],
    ["nombre con emoji", { nombre: "Ana 😀" }, "nombre", /solo letras/],
    ["nombre que solo es HTML", { nombre: "<img src=x onerror=alert(1)>" }, "nombre", /Escribe tu nombre/],
    ["nombre que no es texto", { nombre: { $ne: null } }, "nombre", /Escribe tu nombre/],
    ["WhatsApp con letras", { telefono: "288abc4567" }, "telefono", /solo números/],
    ["WhatsApp de 9 dígitos", { telefono: "288123456" }, "telefono", /10 dígitos/],
    ["WhatsApp de otro país", { telefono: "+1 212 555 0100" }, "telefono", /10 dígitos/],
    ["WhatsApp que empieza con 0", { telefono: "0881234567" }, "telefono", /México/],
    ["cantidad decimal", { items: [{ clave: "x", cantidad: 1.5 }] }, "items", /entero/],
    ["cantidad negativa", { items: [{ clave: "x", cantidad: -3 }] }, "items", /desde 1/],
    ["cantidad cero", { items: [{ clave: "x", cantidad: 0 }] }, "items", /desde 1/],
    ["cantidad de 21", { items: [{ clave: "x", cantidad: 21 }] }, "items", /hasta 20/],
    ["cantidad como texto", { items: [{ clave: "x", cantidad: "2" }] }, "items", /entero/],
    ["la misma rebanada dos veces", { items: [{ clave: "x", cantidad: 1 }, { clave: "x", cantidad: 1 }] }, "items", /Revisa/],
    ["sin rebanadas", { items: [] }, "items", /Revisa/],
    ["fecha que no existe", { fecha: "2026-02-30" }, "fecha", /fecha/],
    ["fecha con otro formato", { fecha: "24/12/2026" }, "fecha", /fecha/],
    ["franja al revés", { franja: "12:00-10:00" }, "franja", /horarios/],
    ["franja inventada", { franja: "mañana" }, "franja", /horarios/],
    ["entrega desconocida", { entrega: "dron" }, "entrega", /recibir/],
    ["domicilio sin colonia", { entrega: "domicilio", direccion: "Calle Hidalgo 5" }, "zona_id", /colonia/],
    ["colonia que no es de la lista", { entrega: "domicilio", zona_id: "'; drop table zonas", direccion: "Calle Hidalgo 5" }, "zona_id", /colonia/],
    ["\"otra\" colonia vacía", { entrega: "domicilio", zona_id: "otra", colonia: "  ", direccion: "Calle Hidalgo 5" }, "colonia", /colonia/],
    ["\"otra\" colonia de 61", { entrega: "domicilio", zona_id: "otra", colonia: "C".repeat(61), direccion: "Calle Hidalgo 5" }, "colonia", /60/],
    ["dirección corta", { entrega: "domicilio", zona_id: "otra", colonia: "Centro", direccion: "C 1" }, "direccion", /completa/],
    ["dirección de 201", { entrega: "domicilio", zona_id: "otra", colonia: "Centro", direccion: "a".repeat(201) }, "direccion", /200/],
    ["notas de 301", { notas: "a".repeat(301) }, "notas", /300/],
    ["correo sin @", { correo: "ana.example.com" }, "correo", /nombre@ejemplo\.com/],
    ["correo con espacios", { correo: "ana lopez@example.com" }, "correo", /sin espacios/],
    ["correo sin dominio", { correo: "ana@example" }, "correo", /correo/],
    ["correo de más de 254", { correo: `${"a".repeat(60)}@${"b".repeat(200)}.com` }, "correo", /254/],
    ["correo con HTML", { correo: "<script>@x.com" }, "correo", /correo/],
    ["sin aceptar el aviso", { aviso_privacidad: "true" }, "aviso_privacidad", /aviso de privacidad/],
    ["tipo desconocido (400: no es un campo del formulario)", { tipo: "boda" }, "tipo", /no es válido/, 400],
  ];
  for (const [nombre, extra, campo, mensaje, estado = 422] of casos) {
    test(nombre, async () => {
      const r = await llamar(base(extra));
      assert.equal(r.status, estado, JSON.stringify(r.cuerpo));
      assert.equal(r.cuerpo.ok, false);
      assert.equal(r.cuerpo.campo, campo);
      assert.match(r.cuerpo.mensaje, mensaje);
      assert.ok(r.cuerpo.errores && r.cuerpo.errores[campo], "trae todos los errores por campo");
    });
  }
  test("pastel: dedicatoria con emoji o de más de 40, cambios de más de 500, sin cotización", async () => {
    let r = await llamar(pastel({ dedicatoria: "Te amo ❤️" }));
    assert.equal(r.status, 422);
    assert.equal(r.cuerpo.campo, "dedicatoria");
    assert.match(r.cuerpo.mensaje, /sin emojis/);
    r = await llamar(pastel({ dedicatoria: "F".repeat(41) }));
    assert.equal(r.cuerpo.campo, "dedicatoria");
    r = await llamar(pastel({ cambios: "x".repeat(501) }));
    assert.equal(r.cuerpo.campo, "cambios");
    assert.match(r.cuerpo.mensaje, /500/);
    r = await llamar(base({ tipo: "pastel", items: undefined, cotizacion: "pastel" }));
    assert.equal(r.cuerpo.campo, "cotizacion");
  });
  test("varios errores a la vez: el primero según el orden del formulario y la lista completa", async () => {
    const r = await llamar(base({ nombre: "1", telefono: "x", notas: "n".repeat(400) }));
    assert.equal(r.status, 422);
    assert.equal(r.cuerpo.campo, "nombre");
    assert.deepEqual(Object.keys(r.cuerpo.errores), ["nombre", "telefono", "notas"]);
  });
  test("con correo: se guarda en minúsculas y se manda “Recibimos tu pedido”; sin correo, no", async () => {
    await servicio.from("rebanadas").update({ stock: 50 }).eq("id", reb.id);
    const r = await llamar(base({ correo: "  Ana.Lopez@Example.COM " }));
    assert.equal(r.status, 201, JSON.stringify(r.cuerpo));
    const { data } = await servicio.from("pedidos").select("id, correo").eq("folio", r.cuerpo.folio).single();
    assert.equal(data.correo, "ana.lopez@example.com");
    assert.deepEqual(correosCliente.find((c) => c.id === data.id), { id: data.id, clave: "recibido" });
    const sin = await llamar(base());
    const { data: d2 } = await servicio.from("pedidos").select("id, correo").eq("folio", sin.cuerpo.folio).single();
    assert.equal(d2.correo, null);
    assert.ok(!correosCliente.some((c) => c.id === d2.id), "sin correo no se manda nada");
  });
  test("si el correo al cliente falla, el pedido se crea igual", async () => {
    const original = pedido.avisarCliente, errorOriginal = console.error;
    pedido.avisarCliente = async () => { throw new Error("Resend 500"); };
    console.error = () => {};
    try {
      const r = await llamar(base({ correo: "ana@example.com" }));
      assert.equal(r.status, 201, JSON.stringify(r.cuerpo));
      assert.match(r.cuerpo.folio, /^CC-/);
    } finally { pedido.avisarCliente = original; console.error = errorOriginal; }
  });
  test("ninguno de los rechazados creó un pedido", async () => {
    const { data } = await servicio.from("pedidos").select("cliente").like("cliente", `${MARCA}%`);
    assert.ok(!data.some((p) => /\d|<|😀/.test(p.cliente.slice(MARCA.length))), JSON.stringify(data));
  });
  test("lo aceptado se guarda limpio: espacios, etiquetas HTML y +52", async () => {
    await servicio.from("rebanadas").update({ stock: 50 }).eq("id", reb.id);
    const r = await llamar(base({ nombre: `  ${MARCA}   <b>Ana</b>   López  `, telefono: "+52 1 (288) 777 12 34", notas: "  Sin   <i>cubiertos</i>\n\ngracias  " }));
    assert.equal(r.status, 201, JSON.stringify(r.cuerpo));
    const { data } = await servicio.from("pedidos").select("cliente, telefono, notas").eq("folio", r.cuerpo.folio).single();
    assert.deepEqual(data, { cliente: `${MARCA} Ana López`, telefono: "2887771234", notas: "Sin cubiertos gracias" });
  });
});
