// Correos al cliente (api/_lib/correos-cliente.js) y POST /api/correo. SOLO contra dev.
// No manda correos reales: fuera de Production es modo prueba, y en las pruebas de "Production" fetch se reemplaza.
// Limpian lo que crean.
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
Object.assign(process.env, { SUPABASE_URL: dev.url, SUPABASE_PUBLISHABLE_KEY: dev.publishable, SUPABASE_SECRET_KEY: dev.secret });
delete process.env.VERCEL_ENV;
delete process.env.VERCEL_URL;
delete process.env.RESEND_API_KEY;
const correos = require("../api/_lib/correos-cliente.js");
const api = require("../api/correo.js");
const avisarReal = api.avisar;

const MARCA = `Prueba Correo ${crypto.randomUUID().slice(0, 6).replace(/\d/g, (d) => "ghijklmnop"[d])}`;
const CORREO = `cliente-${crypto.randomUUID().slice(0, 8)}@example.com`;
let tokenAdmin, tokenComun, comunId;

const pedidoBase = {
  folio: "CC-0042", tipo: "rebanadas", cliente: "Ana <b>López</b>", fecha: "2026-12-24", franja: "10:00-12:00", entrega: "recoger",
  total: 110, anticipo: null, token_seguimiento: "t".repeat(32), items: [{ nombre: "Pay de limón", cantidad: 2, precio: 55 }],
};
const cfg = { anticipo_porcentaje: 50, whatsapp: "2881234567", datos_anticipo: "Banco Ejemplo\nCLABE 0000 0000 0000 0000 00\nA nombre de <Coco>" };

function llamar(cuerpo, { metodo = "POST", token } = {}) {
  return new Promise((resolver) => {
    const res = { statusCode: 200, setHeader() {}, status(c) { this.statusCode = c; return this; }, json(c) { resolver({ status: this.statusCode, cuerpo: c }); return this; } };
    api({ method: metodo, headers: token ? { authorization: `Bearer ${token}` } : {}, body: cuerpo }, res);
  });
}
const crearPedido = async (extra) => (await servicio.from("pedidos").insert({
  cliente: `${MARCA} Ana`, fecha: "2030-01-07", estado: "confirmado", tipo: "rebanadas", correo: CORREO, total: 110, ...extra,
}).select("id, folio").single()).data;

before(async () => {
  const s = await createClient(dev.url, dev.publishable, opciones).auth.signInWithPassword({ email: dev.env.TEST_ADMIN_EMAIL, password: dev.env.TEST_ADMIN_PASSWORD });
  tokenAdmin = s.data.session.access_token;
  const email = `prueba-noadmin-${crypto.randomUUID().slice(0, 8)}@example.com`, password = crypto.randomBytes(18).toString("base64url");
  comunId = (await servicio.auth.admin.createUser({ email, password, email_confirm: true })).data.user.id;
  tokenComun = (await createClient(dev.url, dev.publishable, opciones).auth.signInWithPassword({ email, password })).data.session.access_token;
});
after(async () => {
  await servicio.from("pedidos").delete().like("cliente", `${MARCA}%`);
  if (comunId) await servicio.auth.admin.deleteUser(comunId);
});

describe("plantillas", () => {
  test("recibido: folio, resumen, fecha y enlace de seguimiento; todo escapado", () => {
    const c = correos.armarCorreo("recibido", pedidoBase, cfg);
    assert.equal(c.asunto, "Recibimos tu pedido CC-0042");
    assert.match(c.html, /CC-0042/);
    assert.match(c.html, /2 × Pay de limón/);
    assert.match(c.html, /jueves, 24 de diciembre/);
    assert.match(c.html, /de 10:00 a 12:00/);
    assert.match(c.html, /href="https:\/\/www\.corazondcoco\.com\/pedido\/t{32}"/);
    assert.match(c.html, /\$110/);
    assert.match(c.html, /Hola Ana &lt;b&gt;López&lt;\/b&gt;,|Hola Ana,/);
    assert.ok(!c.html.includes("<b>López"), "el nombre va escapado");
    assert.match(c.texto, /Ver mi pedido: https:\/\/www\.corazondcoco\.com\/pedido\//);
    assert.match(c.html, /aviso-de-privacidad/);
  });
  test("solo el logo de la marca: ninguna otra imagen (ni fotos del cliente ni del catálogo), sin SVG ni emoji", () => {
    const p = { ...pedidoBase, tipo: "pastel", descripcion: "Pastel de chocolate", diseno: { foto: "https://x/foto.webp" }, fotos_cliente: ["a/b.jpg"], motivo_rechazo: "Agenda llena" };
    for (const clave of ["recibido", "aceptado", "confirmado", "listo", "cancelado", "rechazado"]) {
      const c = correos.armarCorreo(clave, p, cfg);
      const imgs = c.html.match(/<img [^>]*>/g) || [];
      assert.equal(imgs.length, 1, clave);
      assert.match(imgs[0], /src="https:\/\/www\.corazondcoco\.com\/images\/logo-correo\.png" width="120" height="120" alt="Corazón de Coco"/, clave);
      assert.ok(!/background-image|\.webp|\.jpg|<svg|&#9829;|♥/i.test(c.html), clave);
    }
  });
  test("pastel aceptado: total, anticipo (porcentaje) y datos de pago con saltos de línea", () => {
    const c = correos.armarCorreo("aceptado", { ...pedidoBase, tipo: "pastel", total: 900, descripcion: "Pastel" }, cfg);
    assert.match(c.html, /\$900/);
    assert.match(c.html, /\$450/);
    assert.match(c.html, /del 50 %/);
    assert.match(c.html, /Banco Ejemplo<br>CLABE 0000/);
    assert.match(c.html, /A nombre de &lt;Coco&gt;/);
    assert.match(c.texto, /Datos para el pago:\nBanco Ejemplo\nCLABE/);
    const sinDatos = correos.armarCorreo("aceptado", { ...pedidoBase, tipo: "pastel", total: 900 }, { anticipo_porcentaje: 50 });
    assert.match(sinDatos.html, /Te los compartimos por WhatsApp/);
  });
  test("confirmado: total (rebanadas) o anticipo recibido y lo que resta (pastel)", () => {
    assert.match(correos.armarCorreo("confirmado", pedidoBase, cfg).html, /Total[\s\S]*\$110/);
    const pastel = correos.armarCorreo("confirmado", { ...pedidoBase, tipo: "pastel", total: 900, anticipo: 450 }, cfg).html;
    assert.match(pastel, /recibimos tu anticipo de \$450/);
    assert.match(pastel, /Resta por pagar[\s\S]*\$450/);
  });
  test("listo: recoger o va en camino", () => {
    const recoger = correos.armarCorreo("listo", pedidoBase, cfg);
    assert.equal(recoger.asunto, "Tu pedido CC-0042 está listo");
    assert.match(recoger.html, /puedes pasar por él/);
    const domicilio = correos.armarCorreo("listo", { ...pedidoBase, entrega: "domicilio", colonia: "Centro" }, cfg);
    assert.equal(domicilio.asunto, "Tu pedido CC-0042 va en camino");
    assert.match(domicilio.html, /va en camino a tu domicilio en Centro/);
  });
  test("cancelado y no aceptado: con el motivo (escapado) si lo hay", () => {
    const c = correos.armarCorreo("cancelado", { ...pedidoBase, motivo_rechazo: "Se nos fue la luz <ese día>" }, cfg);
    assert.match(c.html, /Motivo/);
    assert.match(c.html, /Se nos fue la luz &lt;ese día&gt;/);
    const r = correos.armarCorreo("rechazado", { ...pedidoBase, motivo_rechazo: null }, cfg);
    assert.equal(r.asunto, "No pudimos aceptar tu pedido CC-0042");
    assert.ok(!/Motivo/.test(r.html), "sin motivo no hay caja de motivo");
  });
  test("enlace de WhatsApp para dudas (10 dígitos → 521… en wa.me, mismo helper que el sitio)", () => {
    assert.match(correos.armarCorreo("listo", pedidoBase, cfg).html, /https:\/\/wa\.me\/5212881234567/);
  });
  test("correo desconocido: error", () => {
    assert.throws(() => correos.armarCorreo("promocion", pedidoBase, cfg));
  });
});

describe("envío", () => {
  test("fuera de Production: modo prueba, sin red y sin datos personales en el log", async () => {
    const fetchOriginal = globalThis.fetch, logOriginal = console.log;
    const logs = [];
    globalThis.fetch = async () => { throw new Error("no debía llamar a la red"); };
    console.log = (...a) => logs.push(a.join(" "));
    try {
      for (const entorno of [undefined, "preview", "development"]) {
        if (entorno) process.env.VERCEL_ENV = entorno; else delete process.env.VERCEL_ENV;
        process.env.RESEND_API_KEY = "re_prueba_no_real";
        const r = await correos.enviarCorreoCliente({ para: CORREO, asunto: "Recibimos tu pedido CC-0042", html: "<p>Ana</p>", texto: "Ana", clave: "recibido", folio: "CC-0042" });
        assert.deepEqual(r, { prueba: true });
      }
    } finally {
      globalThis.fetch = fetchOriginal; console.log = logOriginal;
      delete process.env.VERCEL_ENV; delete process.env.RESEND_API_KEY;
    }
    assert.equal(logs.length, 3);
    for (const l of logs) {
      assert.match(l, /modo prueba.*recibido CC-0042/);
      assert.ok(!l.includes(CORREO) && !l.includes("Ana"), "sin correo ni nombre");
    }
  });
  test("en Production manda con Resend desde no-reply@corazondcoco.com; si Resend falla, lanza error", async () => {
    const fetchOriginal = globalThis.fetch;
    const llamadas = [];
    let respuesta = 200;
    globalThis.fetch = async (url, init) => { llamadas.push({ url, init }); return new Response("{}", { status: respuesta }); };
    process.env.VERCEL_ENV = "production";
    process.env.RESEND_API_KEY = "re_prueba_no_real";
    try {
      const r = await correos.enviarCorreoCliente({ para: CORREO, asunto: "A", html: "<p>h</p>", texto: "t", clave: "listo", folio: "CC-1" });
      assert.deepEqual(r, { enviado: true });
      assert.equal(llamadas[0].url, "https://api.resend.com/emails");
      const cuerpo = JSON.parse(llamadas[0].init.body);
      assert.deepEqual(cuerpo.to, [CORREO]);
      assert.equal(cuerpo.from, "Corazón de Coco <no-reply@corazondcoco.com>");
      respuesta = 500;
      await assert.rejects(correos.enviarCorreoCliente({ para: CORREO, asunto: "A", html: "h", texto: "t", clave: "listo", folio: "CC-1" }), /Resend 500/);
      delete process.env.RESEND_API_KEY;
      await assert.rejects(correos.enviarCorreoCliente({ para: CORREO, asunto: "A", html: "h", texto: "t", clave: "listo", folio: "CC-1" }), /RESEND_API_KEY/);
    } finally {
      globalThis.fetch = fetchOriginal;
      delete process.env.VERCEL_ENV; delete process.env.RESEND_API_KEY;
    }
  });
});

describe("avisarCliente (lee el pedido en dev)", () => {
  test("manda al correo del pedido el correo de su estado", async () => {
    const p = await crearPedido({ estado: "listo", entrega: "recoger" });
    const enviados = [];
    const r = await correos.avisarCliente(p.id, { estado: "listo", enviar: async (c) => { enviados.push(c); return { enviado: true }; } });
    assert.deepEqual(r, { ok: true, clave: "listo", prueba: false });
    assert.equal(enviados[0].para, CORREO);
    assert.equal(enviados[0].folio, p.folio);
    assert.match(enviados[0].asunto, /está listo/);
  });
  test("pastel esperando anticipo: incluye los datos de pago de ajustes_privados", async () => {
    const p = await crearPedido({ estado: "esperando_anticipo", tipo: "pastel", total: 800 });
    let html = "";
    await correos.avisarCliente(p.id, { enviar: async (c) => { html = c.html; return {}; } });
    assert.match(html, /Datos para el pago/);
    assert.match(html, /\$800/);
  });
  test("no manda nada si el estado cambió, si no hay correo o si el estado no lleva correo", async () => {
    const nunca = async () => { throw new Error("no debía mandar"); };
    const p = await crearPedido({ estado: "confirmado" });
    assert.deepEqual(await correos.avisarCliente(p.id, { estado: "listo", enviar: nunca }), { ok: false, motivo: "estado_cambio" });
    const sin = await crearPedido({ correo: null });
    assert.deepEqual(await correos.avisarCliente(sin.id, { enviar: nunca }), { ok: false, motivo: "sin_correo" });
    const prep = await crearPedido({ estado: "en_preparacion" });
    assert.deepEqual(await correos.avisarCliente(prep.id, { enviar: nunca }), { ok: false, motivo: "sin_correo_para_estado" });
    assert.deepEqual(await correos.avisarCliente(crypto.randomUUID(), { enviar: nunca }), { ok: false, motivo: "no_existe" });
  });
});

describe("POST /api/correo", () => {
  test("solo POST, con sesión de administradora y datos válidos", async () => {
    const p = await crearPedido({ estado: "confirmado" });
    assert.equal((await llamar({ pedido: p.id, estado: "confirmado" }, { metodo: "GET", token: tokenAdmin })).status, 405);
    assert.equal((await llamar({ pedido: p.id, estado: "confirmado" })).status, 401, "sin sesión");
    assert.equal((await llamar({ pedido: p.id, estado: "confirmado" }, { token: "no-es-un-token" })).status, 401, "sesión inválida");
    assert.equal((await llamar({ pedido: p.id, estado: "confirmado" }, { token: tokenComun })).status, 403, "usuario sin permiso");
    assert.equal((await llamar({ pedido: "x", estado: "confirmado" }, { token: tokenAdmin })).status, 400);
    assert.equal((await llamar({ pedido: p.id, estado: "en_preparacion" }, { token: tokenAdmin })).status, 400, "estado sin correo");
    assert.equal((await llamar(null, { token: tokenAdmin })).status, 400);
  });
  test("administradora: 200 en modo prueba (aquí no se envía de verdad)", async () => {
    api.avisar = avisarReal;
    const p = await crearPedido({ estado: "confirmado" });
    const r = await llamar({ pedido: p.id, estado: "confirmado" }, { token: tokenAdmin });
    assert.equal(r.status, 200, JSON.stringify(r.cuerpo));
    assert.deepEqual(r.cuerpo, { ok: true, correo: "confirmado", prueba: true });
  });
  test("estado distinto 409, sin correo 422, pedido inexistente 404", async () => {
    const p = await crearPedido({ estado: "confirmado" });
    assert.equal((await llamar({ pedido: p.id, estado: "listo" }, { token: tokenAdmin })).status, 409);
    const sin = await crearPedido({ correo: null, estado: "listo" });
    assert.equal((await llamar({ pedido: sin.id, estado: "listo" }, { token: tokenAdmin })).status, 422);
    assert.equal((await llamar({ pedido: crypto.randomUUID(), estado: "listo" }, { token: tokenAdmin })).status, 404);
  });
  test("si el envío falla: 502 y el estado del pedido no cambia", async () => {
    const p = await crearPedido({ estado: "cancelado", motivo_rechazo: "Sin luz" });
    api.avisar = async () => { throw new Error("Resend 500"); };
    const errorOriginal = console.error;
    console.error = () => {};
    try {
      const r = await llamar({ pedido: p.id, estado: "cancelado" }, { token: tokenAdmin });
      assert.equal(r.status, 502);
      assert.equal(r.cuerpo.ok, false);
    } finally { api.avisar = avisarReal; console.error = errorOriginal; }
    const { data } = await servicio.from("pedidos").select("estado").eq("id", p.id).single();
    assert.equal(data.estado, "cancelado");
  });
});

describe("logo de los correos", () => {
  const { LOGO_CORREO, logoHtml } = require("../api/_lib/logo-correo.js");
  test("PNG 2x con URL absoluta fija, tamaño y alt", () => {
    assert.equal(LOGO_CORREO.url, "https://www.corazondcoco.com/images/logo-correo.png");
    assert.equal(LOGO_CORREO.pixeles, LOGO_CORREO.ancho * 2);
    assert.match(logoHtml(), /^<img src="https:\/\/www\.corazondcoco\.com\/images\/logo-correo\.png" width="120" height="120" alt="Corazón de Coco" style="display:block;/);
  });
  test("el aviso a la dueña y la plantilla de Supabase usan el mismo logo", async () => {
    const avisos = require("../api/_lib/avisos.js");
    const enviados = [];
    process.env.RESEND_API_KEY = "re_prueba_no_real"; process.env.AVISOS_EMAIL = "avisos@example.com";
    const fetchOriginal = globalThis.fetch;
    globalThis.fetch = async (url, init) => { enviados.push(JSON.parse(init.body)); return new Response("{}", { status: 200 }); };
    try { await avisos.enviarCorreo({ asunto: "x", html: "x", texto: "x" }); } finally { globalThis.fetch = fetchOriginal; delete process.env.RESEND_API_KEY; delete process.env.AVISOS_EMAIL; }
    const { readFileSync } = await import("node:fs");
    const plantilla = readFileSync("supabase/templates/recuperar-contrasena.html", "utf8");
    assert.ok(plantilla.includes(logoHtml()), "recuperar-contrasena.html tiene el mismo <img> del logo");
    assert.ok(!/&#9829;/.test(plantilla), "sin el corazón de texto");
    const html = await new Promise((resolver) => {
      avisos.avisarPedidoNuevo({ id: "x", folio: "CC-1", tipo: "pastel", fecha: "2026-12-24", entrega: "recoger" }, {
        enviarPush: async () => ({}), enviarCorreo: async (c) => { resolver(c.html); return {}; },
      });
    });
    assert.ok(html.includes(logoHtml()), "el aviso a la dueña lleva el logo");
  });
});
