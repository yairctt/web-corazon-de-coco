// Pruebas de /api/publicar, /api/keepalive, /api/respaldo y del bucket "respaldos" (SOLO contra el proyecto dev).
// El Deploy Hook se reemplaza por un servidor local: nunca se publica el sitio real.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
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

let hook, llamadasHook = 0, hookFalla = false;
let admin, tokenAdmin, tokenComun, comunId;
const carpetaPrueba = `prueba-${crypto.randomUUID().slice(0, 8)}`;

before(async () => {
  hook = http.createServer((req, res) => { llamadasHook++; res.writeHead(hookFalla ? 500 : 201); res.end("{}"); });
  await new Promise((r) => hook.listen(0, "127.0.0.1", r));
  process.env.VERCEL_DEPLOY_HOOK_URL = `http://127.0.0.1:${hook.address().port}/hook`;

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
  hook.close();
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
  test("admin: 202 y una sola llamada al Deploy Hook; la segunda en menos de 2 min: 429", async () => {
    const a = await llamar(publicar, { metodo: "POST", headers: { authorization: `Bearer ${tokenAdmin}` } });
    assert.equal(a.status, 202);
    assert.equal(llamadasHook, 1);
    const b = await llamar(publicar, { metodo: "POST", headers: { authorization: `Bearer ${tokenAdmin}` } });
    assert.equal(b.status, 429);
    assert.ok(b.cuerpo.espera > 0 && b.cuerpo.espera <= 120);
    assert.equal(llamadasHook, 1);
  });
  test("si el Deploy Hook falla: 502 y la solicitud queda como error (no bloquea reintentar)", async () => {
    await servicio.from("publicaciones").delete().gte("id", 0);
    hookFalla = true;
    const r = await llamar(publicar, { metodo: "POST", headers: { authorization: `Bearer ${tokenAdmin}` } });
    hookFalla = false;
    assert.equal(r.status, 502);
    const { data } = await servicio.from("publicaciones").select("estado");
    assert.deepEqual(data.map((x) => x.estado), ["error"]);
    assert.equal((await llamar(publicar, { metodo: "POST", headers: { authorization: `Bearer ${tokenAdmin}` } })).status, 202);
  });
  test("la clave pública no puede pedir publicaciones directo en la base", async () => {
    const { error } = await publico.rpc("solicitar_publicacion");
    assert.notEqual(error, null);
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
