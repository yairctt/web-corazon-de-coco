// Pruebas de /api/publicar, /api/keepalive, /api/respaldo y del bucket "respaldos" (SOLO contra el proyecto dev).
// El Deploy Hook se simula (fetch interceptado solo para su URL): nunca se publica el sitio real.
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
const publico = createClient(dev.url, dev.publishable, opciones);

// Las funciones leen la configuración de process.env (como en Vercel), aquí apuntando a dev
process.env.SUPABASE_URL = dev.url;
process.env.SUPABASE_PUBLISHABLE_KEY = dev.publishable;
process.env.SUPABASE_SECRET_KEY = dev.secret;
process.env.CRON_SECRET = crypto.randomBytes(16).toString("hex");

const publicar = require("../api/publicar.js");
const keepalive = require("../api/keepalive.js");
const respaldoApi = require("../api/respaldo.js");
const { hacerRespaldo, TABLAS } = require("../api/_lib/respaldo.js");

/** Llama a un handler de Vercel con un req/res mínimos. */
function llamar(handler, { metodo = "GET", headers = {} } = {}) {
  return new Promise((resolver) => {
    const res = {
      statusCode: 200, cabeceras: {},
      setHeader(k, v) { this.cabeceras[k.toLowerCase()] = v; },
      status(c) { this.statusCode = c; return this; },
      json(cuerpo) { resolver({ status: this.statusCode, cuerpo }); return this; },
    };
    handler({ method: metodo, headers }, res);
  });
}

// Deploy Hook simulado: solo se intercepta su URL; Supabase sigue usando el fetch real.
const HOOK = "https://api.vercel.com/v1/integrations/deploy/prj_prueba/abc123";
const fetchReal = globalThis.fetch;
let llamadasHook = 0;
let respuestaHook = () => new Response(JSON.stringify({ job: { id: "job_prueba_1", state: "PENDING", createdAt: Date.now() } }), { status: 201 });
const conHook = async (respuesta, fn) => {
  const antes = respuestaHook;
  respuestaHook = respuesta;
  try { return await fn(); } finally { respuestaHook = antes; }
};
let admin, tokenAdmin, tokenComun, comunId;
const carpetaPrueba = `prueba-${crypto.randomUUID().slice(0, 8)}`;

before(async () => {
  globalThis.fetch = (url, opciones) => {
    if (String(url).startsWith("https://api.vercel.com/")) {
      llamadasHook++;
      assert.equal(String(url), HOOK, "se llama al hook con la URL sin espacios");
      return Promise.resolve(respuestaHook());
    }
    return fetchReal(url, opciones);
  };
  process.env.VERCEL_DEPLOY_HOOK_URL = `  ${HOOK}\n`; // con espacios: se recorta

  admin = createClient(dev.url, dev.publishable, opciones);
  const { data, error } = await admin.auth.signInWithPassword({ email: dev.env.TEST_ADMIN_EMAIL, password: dev.env.TEST_ADMIN_PASSWORD });
  assert.equal(error, null, "la cuenta de prueba (admin) debe poder entrar");
  tokenAdmin = data.session.access_token;

  const email = `prueba-noadmin-${crypto.randomUUID().slice(0, 8)}@example.com`;
  const password = crypto.randomBytes(18).toString("base64url");
  const u = await servicio.auth.admin.createUser({ email, password, email_confirm: true });
  comunId = u.data.user.id;
  const comun = createClient(dev.url, dev.publishable, opciones);
  tokenComun = (await comun.auth.signInWithPassword({ email, password })).data.session.access_token;
  await servicio.from("publicaciones").delete().gte("id", 0);
});

after(async () => {
  globalThis.fetch = fetchReal;
  if (comunId) await servicio.auth.admin.deleteUser(comunId);
  await servicio.from("publicaciones").delete().gte("id", 0);
  const { data } = await servicio.storage.from("respaldos").list(carpetaPrueba, { limit: 100 });
  if (data && data.length) await servicio.storage.from("respaldos").remove(data.map((f) => `${carpetaPrueba}/${f.name}`));
});

describe("/api/publicar", () => {
  test("solo POST", async () => {
    assert.equal((await llamar(publicar, { metodo: "GET" })).status, 405);
  });
  test("sin sesión o con sesión falsa: 401, y no llama al Deploy Hook", async () => {
    assert.equal((await llamar(publicar, { metodo: "POST" })).status, 401);
    assert.equal((await llamar(publicar, { metodo: "POST", headers: { authorization: "Bearer no-es-un-token" } })).status, 401);
    assert.equal((await llamar(publicar, { metodo: "POST", headers: { authorization: `Bearer ${dev.publishable}` } })).status, 401);
    assert.equal(llamadasHook, 0);
  });
  test("cuenta que no es admin: 403", async () => {
    assert.equal((await llamar(publicar, { metodo: "POST", headers: { authorization: `Bearer ${tokenComun}` } })).status, 403);
    assert.equal(llamadasHook, 0);
  });
  test("admin + hook 201 con job: 202, guarda el job; la segunda en menos de 2 min: 429 con la espera", async () => {
    const a = await llamar(publicar, { metodo: "POST", headers: { authorization: `Bearer ${tokenAdmin}` } });
    assert.equal(a.status, 202);
    assert.equal(a.cuerpo.job, "job_prueba_1");
    assert.equal(llamadasHook, 1);
    const { data } = await servicio.from("publicaciones").select("estado, job_id").eq("id", a.cuerpo.id).single();
    assert.deepEqual(data, { estado: "solicitada", job_id: "job_prueba_1" });
    const b = await llamar(publicar, { metodo: "POST", headers: { authorization: `Bearer ${tokenAdmin}` } });
    assert.equal(b.status, 429);
    assert.ok(b.cuerpo.espera > 0 && b.cuerpo.espera <= 120);
    assert.equal(llamadasHook, 1);
  });
  for (const [nombre, respuesta] of [
    ["hook 500", () => new Response("{}", { status: 500 })],
    ["hook 200 sin job", () => new Response(JSON.stringify({ ok: true }), { status: 200 })],
    ["hook 201 sin job.id", () => new Response(JSON.stringify({ job: {} }), { status: 201 })],
    ["hook 201 sin JSON", () => new Response("no es json", { status: 201 })],
    ["hook que no responde", () => Promise.reject(new Error("tiempo agotado"))],
  ]) {
    test(`${nombre}: 502 y la solicitud queda como error (no bloquea reintentar)`, async () => {
      await servicio.from("publicaciones").delete().gte("id", 0);
      const antes = llamadasHook;
      const r = await conHook(respuesta, () => llamar(publicar, { metodo: "POST", headers: { authorization: `Bearer ${tokenAdmin}` } }));
      assert.equal(r.status, 502);
      assert.equal(r.cuerpo.error, "No se pudo iniciar la publicación");
      assert.equal(llamadasHook, antes + 1);
      const { data } = await servicio.from("publicaciones").select("estado, job_id, detalle");
      assert.equal(data.length, 1);
      assert.equal(data[0].estado, "error");
      assert.equal(data[0].job_id, null);
      assert.ok(!/api\.vercel\.com|abc123/.test(data[0].detalle || ""), "el detalle no lleva la URL del hook");
      assert.equal((await llamar(publicar, { metodo: "POST", headers: { authorization: `Bearer ${tokenAdmin}` } })).status, 202);
    });
  }
  for (const [nombre, valor] of [
    ["sin VERCEL_DEPLOY_HOOK_URL", undefined],
    ["URL que no es de Vercel", "https://ejemplo.com/v1/integrations/deploy/x"],
    ["URL http", "http://api.vercel.com/v1/integrations/deploy/x"],
    ["solo el prefijo", "https://api.vercel.com/v1/integrations/deploy/"],
  ]) {
    test(`${nombre}: 500 “Falta configurar la publicación”, sin llamar al hook ni registrar`, async () => {
      await servicio.from("publicaciones").delete().gte("id", 0);
      const original = process.env.VERCEL_DEPLOY_HOOK_URL;
      if (valor === undefined) delete process.env.VERCEL_DEPLOY_HOOK_URL; else process.env.VERCEL_DEPLOY_HOOK_URL = valor;
      const antes = llamadasHook;
      const r = await llamar(publicar, { metodo: "POST", headers: { authorization: `Bearer ${tokenAdmin}` } });
      process.env.VERCEL_DEPLOY_HOOK_URL = original;
      assert.equal(r.status, 500);
      assert.equal(r.cuerpo.error, "Falta configurar la publicación");
      assert.ok(!JSON.stringify(r.cuerpo).includes("vercel.com"), "no expone la URL");
      assert.equal(llamadasHook, antes);
      assert.equal((await servicio.from("publicaciones").select("id")).data.length, 0);
    });
  }
  test("registrar_publicacion_job: no se puede llamar con la clave pública", async () => {
    const { error } = await publico.rpc("registrar_publicacion_job", { p_id: 1, p_job: "x" });
    assert.notEqual(error, null);
  });
  test("la clave pública no puede pedir publicaciones directo en la base", async () => {
    const { error } = await publico.rpc("solicitar_publicacion");
    assert.notEqual(error, null);
  });
});

// Entornos: local con `npm run dev` (reconstruye), vista previa de Vercel (no publica) y Production (Deploy Hook).
describe("/api/publicar según el entorno", () => {
  const RECONSTRUIR = Symbol.for("corazondcoco.reconstruirLocal");
  const VARS = ["VERCEL", "VERCEL_ENV", "VERCEL_URL", "VERCEL_DEPLOY_HOOK_URL"];
  let reconstrucciones = 0;
  /** Corre fn con las variables dadas (el resto de VARS sin definir) y, si local, con la señal de dev.mjs. */
  const conEntorno = async ({ vars = {}, local = false }, fn) => {
    const antes = Object.fromEntries(VARS.map((k) => [k, process.env[k]]));
    for (const k of VARS) { if (k in vars) process.env[k] = vars[k]; else delete process.env[k]; }
    if (local) globalThis[RECONSTRUIR] = () => { reconstrucciones++; return { enCola: reconstrucciones > 1 }; };
    try { return await fn(); } finally {
      delete globalThis[RECONSTRUIR];
      for (const k of VARS) { if (antes[k] === undefined) delete process.env[k]; else process.env[k] = antes[k]; }
    }
  };
  const pedir = (token = tokenAdmin) => llamar(publicar, { metodo: "POST", headers: token ? { authorization: `Bearer ${token}` } : {} });
  const filas = async () => (await servicio.from("publicaciones").select("id")).data.length;

  test("local (señal de dev.mjs): 202 sin Deploy Hook, sin límite de 2 min y sin registrar en la base", async () => {
    await servicio.from("publicaciones").delete().gte("id", 0);
    reconstrucciones = 0;
    const hookAntes = llamadasHook;
    await conEntorno({ local: true }, async () => {
      const a = await pedir();
      assert.equal(a.status, 202);
      assert.deepEqual(a.cuerpo, { ok: true, local: true });
      assert.equal((await pedir()).status, 202, "la segunda (en cola) también es 202");
    });
    assert.equal(reconstrucciones, 2);
    assert.equal(llamadasHook, hookAntes, "nunca llama al Deploy Hook");
    assert.equal(await filas(), 0);
  });
  test("local: sin sesión 401, sesión falsa 401, no admin 403; ninguna reconstruye", async () => {
    reconstrucciones = 0;
    await conEntorno({ local: true }, async () => {
      assert.equal((await pedir(null)).status, 401);
      assert.equal((await pedir("no-es-un-token")).status, 401);
      assert.equal((await pedir(tokenComun)).status, 403);
    });
    assert.equal(reconstrucciones, 0);
  });
  test("vista previa (VERCEL_ENV=preview): 200 “vista-previa”, sin hook, sin reconstruir y sin registrar", async () => {
    await servicio.from("publicaciones").delete().gte("id", 0);
    reconstrucciones = 0;
    const hookAntes = llamadasHook;
    const r = await conEntorno({ vars: { VERCEL: "1", VERCEL_ENV: "preview", VERCEL_DEPLOY_HOOK_URL: HOOK }, local: true }, () => pedir());
    assert.equal(r.status, 200);
    assert.equal(r.cuerpo.estado, "vista-previa");
    assert.equal(llamadasHook, hookAntes);
    assert.equal(reconstrucciones, 0);
    assert.equal(await filas(), 0);
    const sinSesion = await conEntorno({ vars: { VERCEL: "1", VERCEL_ENV: "preview" } }, () => pedir(null));
    assert.equal(sinSesion.status, 401);
  });
  test("production sin VERCEL_DEPLOY_HOOK_URL: 500 “Falta configurar la publicación”", async () => {
    const r = await conEntorno({ vars: { VERCEL: "1", VERCEL_ENV: "production" } }, () => pedir());
    assert.equal(r.status, 500);
    assert.equal(r.cuerpo.error, "Falta configurar la publicación");
  });
  // Con VERCEL_ENV=production, _lib/supabase no se conecta a dev (500 "Configuración incompleta"): igual sirve para
  // comprobar que la señal se ignora. Con VERCEL o VERCEL_URL solos, se llega hasta el Deploy Hook (simulado).
  for (const [nombre, vars, conHookEsperado] of [
    ["VERCEL=1", { VERCEL: "1" }, true],
    ["solo VERCEL_URL", { VERCEL_URL: "algo.vercel.app" }, true],
    ["VERCEL=1 + VERCEL_ENV=production", { VERCEL: "1", VERCEL_ENV: "production" }, false],
    ["solo VERCEL_ENV=production", { VERCEL_ENV: "production" }, false],
  ]) {
    test(`seguridad: en Vercel (${nombre}) la reconstrucción local nunca se activa, aunque exista la señal`, async () => {
      await servicio.from("publicaciones").delete().gte("id", 0);
      reconstrucciones = 0;
      const hookAntes = llamadasHook;
      const r = await conEntorno({ vars: { ...vars, VERCEL_DEPLOY_HOOK_URL: HOOK }, local: true }, () => pedir());
      assert.equal(reconstrucciones, 0);
      assert.notEqual(r.cuerpo.local, true);
      if (conHookEsperado) {
        assert.equal(r.status, 202);
        assert.equal(r.cuerpo.job, "job_prueba_1", "usa el Deploy Hook");
        assert.equal(llamadasHook, hookAntes + 1);
      } else {
        assert.deepEqual([r.status, r.cuerpo.error], [500, "Configuración incompleta"]);
        assert.equal(llamadasHook, hookAntes);
      }
    });
  }
  test("seguridad: la señal solo la pone scripts/dev.mjs (nada en api/ ni en el build la define)", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const archivos = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => d.isDirectory() ? archivos(path.join(dir, d.name)) : [path.join(dir, d.name)]);
    const conSenal = [...archivos("api"), ...archivos("scripts"), "vercel.mjs"]
      .filter((f) => /\.(m?js)$/.test(f) && fs.readFileSync(f, "utf8").includes("corazondcoco.reconstruirLocal"))
      .map((f) => f.split(path.sep).join("/")).sort();
    assert.deepEqual(conSenal, ["api/publicar.js", "scripts/dev.mjs"]);
    assert.ok(!/globalThis\[RECONSTRUIR_LOCAL\]\s*=(?!=)/.test(fs.readFileSync("api/publicar.js", "utf8")), "api/publicar.js solo la lee");
  });
});

describe("crons", () => {
  test("keepalive: sin CRON_SECRET 401; con él 200", async () => {
    assert.equal((await llamar(keepalive)).status, 401);
    assert.equal((await llamar(keepalive, { headers: { authorization: "Bearer otro" } })).status, 401);
    assert.equal((await llamar(keepalive, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } })).status, 200);
  });
  test("respaldo: sin CRON_SECRET 401; sin clave secreta 500 con mensaje claro", async () => {
    assert.equal((await llamar(respaldoApi)).status, 401);
    const secreta = process.env.SUPABASE_SECRET_KEY;
    delete process.env.SUPABASE_SECRET_KEY;
    const r = await llamar(respaldoApi, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
    process.env.SUPABASE_SECRET_KEY = secreta;
    assert.equal(r.status, 500);
  });
});

describe("respaldos", () => {
  test("guarda todas las tablas y conserva solo los más recientes", async () => {
    const base = Date.UTC(2026, 0, 1);
    for (let i = 0; i < 3; i++) await hacerRespaldo({ ahora: new Date(base + i * 864e5), carpeta: carpetaPrueba, conservar: 2 });
    const { data } = await servicio.storage.from("respaldos").list(carpetaPrueba, { limit: 100 });
    const nombres = data.map((f) => f.name).sort();
    assert.deepEqual(nombres, ["respaldo-2026-01-02T00-00-00.json", "respaldo-2026-01-03T00-00-00.json"]);
    const blob = (await servicio.storage.from("respaldos").download(`${carpetaPrueba}/${nombres[1]}`)).data;
    const json = JSON.parse(await blob.text());
    assert.equal(json.formato, "corazon-de-coco-respaldo");
    assert.deepEqual(Object.keys(json.tablas).sort(), [...TABLAS].sort());
    assert.ok(json.tablas.productos.length > 0 && json.tablas.ajustes.length === 1);
    for (const t of ["zonas_entrega", "pedido_items", "ajustes_privados"]) assert.ok(TABLAS.includes(t) && Array.isArray(json.tablas[t]), `falta ${t}`);
    assert.equal(json.tablas.ajustes_privados.length, 1);
    assert.ok(!("admins" in json.tablas), "sin datos de cuentas");
  });
  test("el público no puede listar ni descargar respaldos", async () => {
    const lista = await publico.storage.from("respaldos").list(carpetaPrueba);
    assert.equal((lista.data || []).length, 0);
    const desc = await publico.storage.from("respaldos").download(`${carpetaPrueba}/respaldo-2026-01-03T00-00-00.json`);
    assert.notEqual(desc.error, null);
    const sub = await publico.storage.from("respaldos").upload(`${carpetaPrueba}/x.json`, "{}", { contentType: "application/json" });
    assert.notEqual(sub.error, null);
  });
  test("la admin puede leer todas las tablas del respaldo del panel", async () => {
    for (const t of TABLAS) assert.equal((await admin.from(t).select("*").limit(1)).error, null, t);
  });
  test("la admin lista y descarga con URL firmada, pero no puede subir ni borrar", async () => {
    const lista = await admin.storage.from("respaldos").list(carpetaPrueba);
    assert.equal(lista.data.length, 2);
    const firmada = await admin.storage.from("respaldos").createSignedUrl(`${carpetaPrueba}/${lista.data[0].name}`, 60);
    assert.equal(firmada.error, null);
    assert.equal((await fetch(firmada.data.signedUrl)).status, 200);
    assert.notEqual((await admin.storage.from("respaldos").upload(`${carpetaPrueba}/x.json`, "{}", { contentType: "application/json" })).error, null);
    await admin.storage.from("respaldos").remove([`${carpetaPrueba}/${lista.data[0].name}`]);
    assert.equal((await servicio.storage.from("respaldos").list(carpetaPrueba)).data.length, 2, "la admin no pudo borrar");
  });
});
