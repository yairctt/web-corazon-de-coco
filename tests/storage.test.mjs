// Pruebas del bucket "fotos" (Storage). SIEMPRE contra el proyecto dev.
//   npm run test:db
// Los archivos de prueba van en la carpeta "pruebas/" del bucket y se borran al terminar.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import sharp from "sharp";
import { createClient } from "@supabase/supabase-js";
import { proyecto } from "../scripts/lib/entorno.mjs";

const dev = proyecto("dev");
const prod = (() => { try { return proyecto("prod"); } catch { return null; } })();
if (prod && new URL(prod.url).host === new URL(dev.url).host) throw new Error("SUPABASE_DEV_URL apunta a producción. Abortando.");

const opciones = { auth: { persistSession: false, autoRefreshToken: false } };
const servicio = createClient(dev.url, dev.secret, opciones);
const publico = createClient(dev.url, dev.publishable, opciones);
let admin, comun, comunId;
const BUCKET = "fotos";
const carpeta = `pruebas/${crypto.randomUUID().slice(0, 8)}`;
let webp, png;

before(async () => {
  webp = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#e8c4b0" } }).webp().toBuffer();
  png = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#e8c4b0" } }).png().toBuffer();

  admin = createClient(dev.url, dev.publishable, opciones);
  const { error } = await admin.auth.signInWithPassword({ email: dev.env.TEST_ADMIN_EMAIL, password: dev.env.TEST_ADMIN_PASSWORD });
  if (error) throw new Error(`No se pudo iniciar sesión con la cuenta de pruebas: ${error.message}`);

  const email = `prueba-noadmin-${crypto.randomUUID().slice(0, 8)}@example.com`;
  const password = crypto.randomBytes(18).toString("base64url");
  const { data, error: e1 } = await servicio.auth.admin.createUser({ email, password, email_confirm: true });
  if (e1) throw e1;
  comunId = data.user.id;
  comun = createClient(dev.url, dev.publishable, opciones);
  const { error: e2 } = await comun.auth.signInWithPassword({ email, password });
  if (e2) throw e2;
});

after(async () => {
  const { data } = await servicio.storage.from(BUCKET).list(carpeta);
  if (data?.length) await servicio.storage.from(BUCKET).remove(data.map((f) => `${carpeta}/${f.name}`));
  if (comunId) await servicio.auth.admin.deleteUser(comunId);
});

const subir = (cliente, nombre, buf, tipo = "image/webp", upsert = false) =>
  cliente.storage.from(BUCKET).upload(`${carpeta}/${nombre}`, buf, { contentType: tipo, upsert });

describe("Bucket fotos", () => {
  test("el público NO puede subir", async () => {
    assert.notEqual((await subir(publico, "publico.webp", webp)).error, null);
  });

  test("un usuario que no es admin NO puede subir", async () => {
    assert.notEqual((await subir(comun, "comun.webp", webp)).error, null);
  });

  test("el admin sube un WebP y cualquiera lo ve por su URL pública", async () => {
    const { error } = await subir(admin, "foto.webp", webp);
    assert.equal(error, null);
    const url = publico.storage.from(BUCKET).getPublicUrl(`${carpeta}/foto.webp`).data.publicUrl;
    const res = await fetch(url);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "image/webp");
  });

  test("el público NO puede listar el bucket", async () => {
    const { data, error } = await publico.storage.from(BUCKET).list(carpeta);
    assert.ok(error !== null || data.length === 0, "el público pudo listar archivos");
  });

  test("el público y un usuario común NO pueden borrar ni reemplazar", async () => {
    await publico.storage.from(BUCKET).remove([`${carpeta}/foto.webp`]);
    await comun.storage.from(BUCKET).remove([`${carpeta}/foto.webp`]);
    await subir(publico, "foto.webp", png, "image/webp", true);
    const { data } = await servicio.storage.from(BUCKET).list(carpeta);
    const foto = data.find((f) => f.name === "foto.webp");
    assert.ok(foto, "la foto fue borrada");
    assert.equal(foto.metadata.size, webp.length, "la foto fue reemplazada");
  });

  test("acepta WebP y JPEG (respaldo de iPhone), rechaza otros formatos", async () => {
    assert.notEqual((await subir(admin, "foto.png", png, "image/png")).error, null);
    const jpg = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#e8c4b0" } }).jpeg().toBuffer();
    assert.equal((await subir(admin, "foto.jpg", jpg, "image/jpeg")).error, null);
    assert.equal((await admin.storage.from(BUCKET).remove([`${carpeta}/foto.jpg`])).error, null);
  });

  test("rechaza archivos de más de 3 MB", async () => {
    assert.notEqual((await subir(admin, "grande.webp", Buffer.alloc(3.2 * 1024 * 1024, 1))).error, null);
  });

  test("el admin reemplaza y borra", async () => {
    assert.equal((await subir(admin, "foto.webp", webp, "image/webp", true)).error, null);
    assert.equal((await admin.storage.from(BUCKET).remove([`${carpeta}/foto.webp`])).error, null);
    const { data } = await servicio.storage.from(BUCKET).list(carpeta);
    assert.ok(!data.some((f) => f.name === "foto.webp"));
  });
});
