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

const MARCA = `[PRUEBA] api ${crypto.randomUUID().slice(0, 6)}`;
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
