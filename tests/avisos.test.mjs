// Avisos a la dueña (push y correo), recordatorios y "Probar aviso". SOLO contra dev.
// No manda correos ni notificaciones reales: web-push y fetch de Resend se reemplazan en la prueba.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { createClient } from "@supabase/supabase-js";
import { proyecto } from "../scripts/lib/entorno.mjs";

const require = createRequire(import.meta.url);
const dev = proyecto("dev");
const opciones = { auth: { persistSession: false, autoRefreshToken: false } };
const servicio = createClient(dev.url, dev.secret, opciones);
const webpush = require("web-push");
const claves = webpush.generateVAPIDKeys();
Object.assign(process.env, {
  SUPABASE_URL: dev.url, SUPABASE_PUBLISHABLE_KEY: dev.publishable, SUPABASE_SECRET_KEY: dev.secret,
  VAPID_PUBLIC_KEY: claves.publicKey, VAPID_PRIVATE_KEY: claves.privateKey, VAPID_SUBJECT: "mailto:pruebas@example.com",
  RESEND_API_KEY: "re_prueba_no_real", AVISOS_EMAIL: "avisos@example.com", RECORDATORIOS_SECRET: crypto.randomBytes(24).toString("hex"),
});
delete process.env.VERCEL_ENV;
const avisos = require("../api/_lib/avisos.js");
const recordatorios = require("../api/recordatorios.js");
const prueba = require("../api/avisos-prueba.js");

const MARCA = `Prueba Avisos ${crypto.randomUUID().slice(0, 6).replace(/\d/g, (d) => "ghijklmnop"[d])}`; // solo letras: es un nombre válido
let adminId, tokenAdmin, tokenComun, comunId;
const enviados = [];
const sendOriginal = webpush.sendNotification;

function llamar(handler, { metodo = "POST", headers = {} } = {}) {
  return new Promise((resolver) => {
    const res = { statusCode: 200, setHeader() {}, status(c) { this.statusCode = c; return this; }, json(c) { resolver({ status: this.statusCode, cuerpo: c }); return this; } };
    handler({ method: metodo, headers, body: {} }, res);
  });
}

before(async () => {
  const admin = createClient(dev.url, dev.publishable, opciones);
  const s = await admin.auth.signInWithPassword({ email: dev.env.TEST_ADMIN_EMAIL, password: dev.env.TEST_ADMIN_PASSWORD });
  tokenAdmin = s.data.session.access_token;
  adminId = s.data.user.id;
  const email = `prueba-noadmin-${crypto.randomUUID().slice(0, 8)}@example.com`, password = crypto.randomBytes(18).toString("base64url");
  comunId = (await servicio.auth.admin.createUser({ email, password, email_confirm: true })).data.user.id;
  tokenComun = (await createClient(dev.url, dev.publishable, opciones).auth.signInWithPassword({ email, password })).data.session.access_token;
  // web-push simulado: endpoints que terminan en /410 "ya no existen"
  webpush.sendNotification = async (sub, datos) => {
    enviados.push({ endpoint: sub.endpoint, datos: JSON.parse(datos) });
    if (sub.endpoint.endsWith("/410")) { const e = new Error("Gone"); e.statusCode = 410; throw e; }
    if (sub.endpoint.endsWith("/500")) { const e = new Error("falla"); e.statusCode = 500; throw e; }
    return { statusCode: 201 };
  };
});

after(async () => {
  webpush.sendNotification = sendOriginal;
  await servicio.from("suscripciones_push").delete().like("endpoint", "https://push.prueba.invalid/%");
  await servicio.from("pedidos").delete().like("cliente", `${MARCA}%`);
  if (comunId) await servicio.auth.admin.deleteUser(comunId);
});

describe("aviso de pedido nuevo", () => {
  test("push sin datos personales y correo con el enlace al pedido", async () => {
    const push = [], correos = [];
    const r = await avisos.avisarPedidoNuevo(
      { id: "abc", folio: "CC-0042", tipo: "pastel", fecha: "2027-01-08", franja: "10:00-12:00", entrega: "domicilio", nombre: "Ana", resumen: "Pastel Grande" },
      { enviarPush: async (d) => push.push(d), enviarCorreo: async (c) => correos.push(c) });
    assert.ok(r.every((x) => x.status === "fulfilled"));
    assert.equal(push[0].titulo, "Pedido nuevo CC-0042");
    assert.match(push[0].cuerpo, /Pastel para el viernes, 8 de enero, de 10:00 a 12:00/);
    assert.ok(!JSON.stringify(push[0]).includes("Ana"), "la notificación no lleva el nombre");
    assert.equal(push[0].url, "/admin/#/pedidos/abc");
    assert.match(correos[0].asunto, /CC-0042 \(pastel\)/);
    assert.ok(correos[0].html.includes("https://www.corazondcoco.com/admin/#/pedidos/abc"));
  });
  test("si un canal falla, el otro igual sale y no lanza error", async () => {
    let correo = 0;
    const r = await avisos.avisarPedidoNuevo({ id: "x", folio: "CC-1", tipo: "rebanadas", fecha: "2027-01-08" },
      { enviarPush: async () => { throw new Error("sin red"); }, enviarCorreo: async () => { correo++; } });
    assert.equal(r[0].status, "rejected");
    assert.equal(correo, 1);
  });
  test("correo por Resend: remitente de la marca y destinatario AVISOS_EMAIL", async () => {
    const fetchOriginal = globalThis.fetch;
    let pedido;
    globalThis.fetch = async (url, op) => { pedido = { url, op }; return new Response("{}", { status: 200 }); };
    try { await avisos.enviarCorreo({ asunto: "A", html: "<p>h</p>", texto: "t" }); } finally { globalThis.fetch = fetchOriginal; }
    const cuerpo = JSON.parse(pedido.op.body);
    assert.equal(pedido.url, "https://api.resend.com/emails");
    assert.equal(cuerpo.from, "Corazón de Coco <no-reply@corazondcoco.com>");
    assert.deepEqual(cuerpo.to, ["avisos@example.com"]);
    assert.equal(pedido.op.headers.Authorization, "Bearer re_prueba_no_real");
  });
});

describe("notificaciones push", () => {
  test("entrega a las suscripciones, borra las que ya no existen (410) y conserva las que fallan por otra razón", async () => {
    const base = "https://push.prueba.invalid/" + crypto.randomUUID().slice(0, 8);
    const filas = ["ok", "410", "500"].map((x) => ({ user_id: adminId, endpoint: `${base}/${x}`, p256dh: claves.publicKey, auth: "c2VjcmV0b2RlcHJ1ZWJhMTI" }));
    assert.equal((await servicio.from("suscripciones_push").insert(filas)).error, null);
    enviados.length = 0;
    const r = await avisos.enviarPush({ titulo: "Prueba", cuerpo: "x", url: "/admin/" }, { usuario: adminId });
    assert.equal(r.entregadas, 1);
    const { data } = await servicio.from("suscripciones_push").select("endpoint, ultimo_uso").like("endpoint", `${base}/%`).order("endpoint");
    assert.deepEqual(data.map((d) => d.endpoint.split("/").pop()), ["500", "ok"], "la de 410 se borró");
    assert.ok(data.find((d) => d.endpoint.endsWith("/ok")).ultimo_uso, "se registra el último uso");
  });
});

describe("/api/recordatorios", () => {
  test("sin el secreto: 401", async () => {
    assert.equal((await llamar(recordatorios)).status, 401);
    assert.equal((await llamar(recordatorios, { headers: { authorization: "Bearer otro" } })).status, 401);
  });
  test("recuerda una sola vez los pedidos Nuevo sin abrir de hace más de 2 h", async () => {
    const hace = (h) => new Date(Date.now() - h * 3600e3).toISOString();
    const base = { fecha: "2027-01-08", tipo: "pastel", origen: "web", estado: "nuevo" };
    await servicio.from("pedidos").insert([
      { ...base, cliente: `${MARCA} viejo`, creado_en: hace(3) },
      { ...base, cliente: `${MARCA} reciente`, creado_en: hace(1) },
      { ...base, cliente: `${MARCA} visto`, creado_en: hace(5), visto_en: hace(4) },
      { ...base, cliente: `${MARCA} aceptado`, creado_en: hace(5), estado: "confirmado" },
    ]);
    const recordados = [];
    recordatorios.avisar = async (lista) => { recordados.push(...lista); };
    const auth = { authorization: `Bearer ${process.env.RECORDATORIOS_SECRET}` };
    const r1 = await llamar(recordatorios, { headers: auth });
    assert.equal(r1.status, 200);
    const nuestros = async () => (await servicio.from("pedidos").select("cliente, recordatorio_en").like("cliente", `${MARCA}%`)).data;
    const { data: folios } = await servicio.from("pedidos").select("cliente, folio").like("cliente", `${MARCA}%`);
    const folioDe = (k) => folios.find((p) => p.cliente.endsWith(k)).folio;
    const viejo = { folio: folioDe("viejo") };
    assert.ok(recordados.some((p) => p.folio === viejo.folio), "avisó del pedido viejo");
    for (const k of ["reciente", "visto", "aceptado"]) assert.ok(!recordados.some((p) => p.folio === folioDe(k)), `no avisa del pedido ${k}`);
    const estado = await nuestros();
    assert.ok(estado.find((p) => p.cliente.endsWith("viejo")).recordatorio_en);
    assert.ok(!estado.find((p) => p.cliente.endsWith("reciente")).recordatorio_en);
    assert.ok(!estado.find((p) => p.cliente.endsWith("visto")).recordatorio_en);
    assert.ok(!estado.find((p) => p.cliente.endsWith("aceptado")).recordatorio_en);
    recordados.length = 0;
    await llamar(recordatorios, { headers: auth });
    assert.ok(!recordados.some((p) => p.folio === viejo.folio), "no lo recuerda dos veces");
  });
});

describe("/api/avisos-prueba", () => {
  test("sin sesión 401, cuenta común 403, admin 200 y solo a sus teléfonos", async () => {
    let usuario;
    prueba.enviar = async (d, op) => { usuario = op.usuario; return { entregadas: 1, total: 1 }; };
    assert.equal((await llamar(prueba)).status, 401);
    assert.equal((await llamar(prueba, { headers: { authorization: `Bearer ${tokenComun}` } })).status, 403);
    const r = await llamar(prueba, { headers: { authorization: `Bearer ${tokenAdmin}` } });
    assert.equal(r.status, 200);
    assert.equal(usuario, adminId);
  });
});
