// Temporadas, presentaciones y sabores. Las pruebas con base de datos van SIEMPRE contra dev.
//   node --test tests/temporadas.test.mjs   (también dentro de npm run test:db)
// Los datos que se crean llevan "[PRUEBA]" y se borran al terminar.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createClient } from "@supabase/supabase-js";
import { proyecto } from "../scripts/lib/entorno.mjs";
import {
  normalizarPresentaciones, normalizarSabores, validarOpciones, precioDesdeDe, mensajeWhatsapp, htmlOpciones, eleccion,
} from "../src/js/comun/presentaciones.mjs";
import { renderTemporadas, temporadasInicio, renderFavoritos, catalogoDesdeSupabase } from "../scripts/lib/contenido.mjs";

const require = createRequire(import.meta.url);

// =============================================================================
describe("Presentaciones y sabores (módulo compartido)", () => {
  test("normaliza: quita filas inválidas, espacios y precios no numéricos", () => {
    assert.deepEqual(normalizarPresentaciones([{ nombre: "  6  piezas ", precio: "345" }, { nombre: "", precio: 1 }, { nombre: "x", precio: -1 }, null]),
      [{ nombre: "6 piezas", precio: 345 }]);
    assert.deepEqual(normalizarSabores([" Limón ", "", 3, "Queso"]), ["Limón", "3", "Queso"]);
  });
  test("«Desde» usa la presentación más barata; sin presentaciones, el precio manual", () => {
    assert.equal(precioDesdeDe([{ nombre: "Grande", precio: 740 }, { nombre: "Chico", precio: 450 }], 999), 450);
    assert.equal(precioDesdeDe([], 300), 300);
    assert.equal(precioDesdeDe([], null), null);
  });
  test("validación del panel", () => {
    assert.deepEqual(validarOpciones([{ nombre: "6 piezas", precio: "345" }, { nombre: "", precio: "" }], ["Limón"]), {});
    assert.ok(validarOpciones([{ nombre: "", precio: "10" }], []).presentaciones);
    assert.ok(validarOpciones([{ nombre: "Caja", precio: "" }], []).presentaciones);
    assert.ok(validarOpciones([], ["x".repeat(81)]).sabores);
    assert.deepEqual(validarOpciones([], ["Chocolate con cheesecake y crema de avellana"]), {});
  });
  test("mensaje de WhatsApp con la elección (y el de siempre sin opciones)", () => {
    assert.equal(mensajeWhatsapp("Mini tartas", { presentacion: "6 piezas", sabor: "Limón", conOpciones: true }), "Hola, me interesa Mini tartas · 6 piezas · Limón");
    assert.equal(mensajeWhatsapp("Red velvet", eleccion([{ nombre: "10 personas", precio: 480 }], [])), "Hola, me interesa Red velvet · 10 personas");
    assert.match(mensajeWhatsapp("Pastel", eleccion([], [])), /^¡Hola! Me gustaría cotizar: Pastel\./);
  });
  test("HTML: tabla siempre; selectores solo con 2 o más opciones; nada sin opciones", () => {
    const html = htmlOpciones({ nombre: "Mini <tartas>", presentaciones: [{ nombre: "3 piezas", precio: 180 }, { nombre: "6 piezas", precio: 345 }], sabores: ["Limón"] });
    assert.match(html, /<th scope="row">3 piezas<\/th><td>\$180<\/td>/);
    assert.match(html, /data-opcion="presentacion"/);
    assert.doesNotMatch(html, /data-opcion="sabor"/);
    assert.match(html, /Sabor: Limón/);
    assert.match(html, /data-nombre="Mini &lt;tartas&gt;"/);
    assert.equal(htmlOpciones({ nombre: "x", presentaciones: [], sabores: [] }), "");
  });
});

describe("Bloque de temporada en Inicio (build)", () => {
  const img = () => "<img>";
  const cats = [
    { id: "a", slug: "pasteles", nombre: "Pasteles" },
    { id: "n", slug: "navidad-2026", nombre: "Navidad 2026", temporada: true, mostrar_en_inicio: true, texto_inicio: "Apártalos" },
  ];
  const prods = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, categoria_id: i < 7 ? "n" : "a", slug: `p${i}`, nombre: `P${i}`, foto: "f.webp", destacado: i === 5 || i === 7, presentaciones: [{ nombre: "Uno", precio: 100 + i }] }));
  const catalogo = catalogoDesdeSupabase(cats, prods);
  test("hasta 6 productos, destacados primero, con «Ver catálogo»", () => {
    const t = temporadasInicio(cats, catalogo);
    assert.equal(t.length, 1);
    const html = renderTemporadas(t, img);
    assert.equal((html.match(/boutique-product-card/g) || []).length, 6);
    assert.ok(html.indexOf('href="/catalogo/navidad-2026/p5"') < html.indexOf('href="/catalogo/navidad-2026/p0"'), "el destacado va primero");
    assert.match(html, /href="\/catalogo\/navidad-2026" class="btn-primary-custom">Ver catálogo/);
    assert.match(html, /Apártalos/);
  });
  test("sin temporada con «Mostrar en Inicio» no hay bloque; los favoritos no repiten la temporada", () => {
    assert.equal(renderTemporadas(temporadasInicio([cats[0], { ...cats[1], mostrar_en_inicio: false }], catalogo), img), "");
    const fav = renderFavoritos(catalogo, img, { excluir: new Set(["navidad-2026"]) });
    assert.match(fav, /\/catalogo\/pasteles\/p7/);
    assert.doesNotMatch(fav, /navidad-2026/);
  });
  test("«Desde» de la tarjeta sale de las presentaciones", () => {
    assert.equal(catalogo.find((p) => p.slug === "p3").precioDesde, 103);
  });
});

// =============================================================================
const dev = proyecto("dev");
const prod = (() => { try { return proyecto("prod"); } catch { return null; } })();
if (prod && new URL(prod.url).host === new URL(dev.url).host) throw new Error("SUPABASE_DEV_URL apunta a producción. Abortando.");
const opciones = { auth: { persistSession: false, autoRefreshToken: false } };
const servicio = createClient(dev.url, dev.secret, opciones);
const publico = createClient(dev.url, dev.publishable, opciones);
const creadas = [];
let hoy;
const dia = (n) => { const d = new Date(`${hoy}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const redir = async (origen) => (await servicio.from("redirecciones").select("destino, permanente").eq("origen", origen).maybeSingle()).data;
async function crearTemporada(nombre, campos) {
  const { data, error } = await servicio.from("categorias").insert({ nombre, temporada: true, orden: 950, ...campos }, { defaultToNull: false }).select().single();
  if (error) throw new Error(error.message);
  creadas.push(data.id);
  const { data: p, error: ep } = await servicio.from("productos").insert({ categoria_id: data.id, nombre: `${nombre} producto` }, { defaultToNull: false }).select().single();
  if (ep) throw new Error(ep.message);
  return { cat: data, prod: p };
}

before(async () => { ({ data: hoy } = await servicio.rpc("hoy_mx")); });
after(async () => {
  await servicio.from("productos").delete().in("categoria_id", creadas);
  await servicio.from("categorias").delete().in("id", creadas);
  await servicio.from("redirecciones").delete().like("origen", "/catalogo/prueba-temporada-%");
  await servicio.from("publicaciones").delete().like("detalle", "Automática (temporadas): %[PRUEBA]%");
});

describe("Categorías de temporada (dev)", () => {
  test("el público ve solo las temporadas vigentes (y sus productos)", async () => {
    const vigente = await crearTemporada("[PRUEBA] Temporada vigente", { activa_desde: dia(-1), activa_hasta: dia(1) });
    const futura = await crearTemporada("[PRUEBA] Temporada futura", { activa_desde: dia(2) });
    const vencida = await crearTemporada("[PRUEBA] Temporada vencida", { activa_hasta: dia(-1) });
    const ids = [vigente, futura, vencida].map((t) => t.cat.id);
    const { data: cats } = await publico.from("categorias").select("id").in("id", ids);
    assert.deepEqual(cats.map((c) => c.id), [vigente.cat.id]);
    const { data: prods } = await publico.from("productos").select("id").in("categoria_id", ids);
    assert.deepEqual(prods.map((p) => p.id), [vigente.prod.id]);
  });

  test("cambiar las fechas para dejarla fuera redirige al catálogo; volver a ponerlas lo quita", async () => {
    const { cat, prod: p } = await crearTemporada("[PRUEBA] Temporada fechas", {});
    await servicio.from("categorias").update({ activa_hasta: dia(-1) }).eq("id", cat.id);
    assert.deepEqual(await redir(`/catalogo/${cat.slug}`), { destino: "/catalogo", permanente: false });
    assert.deepEqual(await redir(`/catalogo/${cat.slug}/${p.slug}`), { destino: "/catalogo", permanente: false });
    await servicio.from("categorias").update({ activa_hasta: dia(3) }).eq("id", cat.id);
    assert.equal(await redir(`/catalogo/${cat.slug}`), null);
  });

  test("revisar_temporadas() apaga las vencidas, deja sus redirecciones y pide publicar", async () => {
    // Se crea vigente y luego se mueve la fecha sin pasar por el trigger de vigencia (como si pasara la medianoche)
    const { cat, prod: p } = await crearTemporada("[PRUEBA] Temporada que vence", { activa_hasta: dia(-1), visible: false });
    await servicio.from("redirecciones").delete().like("origen", `/catalogo/${cat.slug}%`);
    await servicio.from("categorias").update({ visible: true }).eq("id", cat.id); // sigue fuera de fechas: sin redirección
    assert.equal(await redir(`/catalogo/${cat.slug}`), null);
    const { data, error } = await servicio.rpc("revisar_temporadas", { p_llamar: false });
    assert.equal(error, null);
    assert.ok(data.vencidas.includes("[PRUEBA] Temporada que vence"));
    assert.equal(data.publicar, true);
    const { data: fila } = await servicio.from("categorias").select("visible").eq("id", cat.id).single();
    assert.equal(fila.visible, false);
    assert.equal((await redir(`/catalogo/${cat.slug}`)).destino, "/catalogo");
    assert.equal((await redir(`/catalogo/${cat.slug}/${p.slug}`)).destino, "/catalogo");
  });

  test("revisar_temporadas() no la puede llamar el público", async () => {
    const { error } = await publico.rpc("revisar_temporadas", { p_llamar: false });
    assert.ok(error);
  });

  test("hasta no puede ser antes que desde", async () => {
    const { error } = await servicio.from("categorias").insert({ nombre: "[PRUEBA] Temporada al revés", temporada: true, activa_desde: dia(5), activa_hasta: dia(1) });
    assert.ok(error);
  });
});

describe("Presentaciones y sabores en la base (dev)", () => {
  test("acepta listas válidas y rechaza las inválidas", async () => {
    const { cat } = await crearTemporada("[PRUEBA] Temporada opciones", {});
    const fila = (x) => servicio.from("productos").insert({ categoria_id: cat.id, nombre: `[PRUEBA] Op ${Math.random()}`, ...x }).select("id");
    assert.equal((await fila({ presentaciones: [{ nombre: "6 piezas", precio: 345 }], sabores: ["Limón"] })).error, null);
    assert.ok((await fila({ presentaciones: [{ nombre: "", precio: 1 }] })).error);
    assert.ok((await fila({ presentaciones: [{ nombre: "Caja", precio: "345" }] })).error);
    assert.ok((await fila({ presentaciones: [{ nombre: "Caja", precio: 1, extra: true }] })).error);
    assert.ok((await fila({ sabores: [3] })).error);
    assert.ok((await fila({ sabores: {} })).error);
  });
});

describe("/api/publicar-temporadas", () => {
  const api = require("../api/publicar-temporadas.js");
  const llamar = async (headers, metodo = "POST") => {
    const res = { codigo: 0, cuerpo: null, setHeader() {}, status(c) { this.codigo = c; return this; }, json(b) { this.cuerpo = b; return this; } };
    await api({ method: metodo, headers }, res);
    return res;
  };
  test("sin el secreto: 401; fuera de Production no publica", async () => {
    const antes = { s: process.env.RECORDATORIOS_SECRET, e: process.env.VERCEL_ENV };
    process.env.RECORDATORIOS_SECRET = "secreto-de-prueba";
    delete process.env.VERCEL_ENV;
    try {
      assert.equal((await llamar({})).codigo, 401);
      assert.equal((await llamar({ authorization: "Bearer otro" })).codigo, 401);
      const r = await llamar({ authorization: "Bearer secreto-de-prueba" });
      assert.equal(r.codigo, 200);
      assert.equal(r.cuerpo.estado, "sin-publicar");
    } finally {
      if (antes.s === undefined) delete process.env.RECORDATORIOS_SECRET; else process.env.RECORDATORIOS_SECRET = antes.s;
      if (antes.e !== undefined) process.env.VERCEL_ENV = antes.e;
    }
  });
});
