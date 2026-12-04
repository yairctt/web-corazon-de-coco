// Fotos de referencia y diseño del catálogo en pedidos (/api/referencias, /api/pedido, /api/limpiar-referencias)
// SIEMPRE contra Supabase DEV, con las claves de prueba de Cloudflare Turnstile. Limpian lo que crean.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import sharp from "sharp";
import { createClient } from "@supabase/supabase-js";
import { proyecto } from "../scripts/lib/entorno.mjs";

const require = createRequire(import.meta.url);
const dev = proyecto("dev");
const prod = (() => { try { return proyecto("prod"); } catch { return null; } })();
if (prod && new URL(prod.url).host === new URL(dev.url).host) throw new Error("SUPABASE_DEV_URL apunta a producción. Abortando.");

const opciones = { auth: { persistSession: false, autoRefreshToken: false } };
const servicio = createClient(dev.url, dev.secret, opciones);
const publico = createClient(dev.url, dev.publishable, opciones);
const TURNSTILE_OK = "1x0000000000000000000000000000000AA";
const TURNSTILE_NO = "2x0000000000000000000000000000000AA";

process.env.SUPABASE_URL = dev.url;
process.env.SUPABASE_PUBLISHABLE_KEY = dev.publishable;
process.env.SUPABASE_SECRET_KEY = dev.secret;
process.env.TURNSTILE_SECRET_KEY = TURNSTILE_OK;
process.env.HASH_SALT = crypto.randomBytes(32).toString("base64url");
process.env.RECORDATORIOS_SECRET = crypto.randomBytes(24).toString("hex");
delete process.env.VERCEL_ENV;
delete process.env.VERCEL;
const referencias = require("../api/referencias.js");
const pedido = require("../api/pedido.js");
const limpieza = require("../api/limpiar-referencias.js");
pedido.avisar = async () => {}; // sin avisos reales

const MARCA = `Prueba Ref ${crypto.randomUUID().slice(0, 6).replace(/\d/g, (d) => "ghijklmnop"[d])}`; // solo letras: es un nombre válido
const ORIGEN = "https://www.corazondcoco.com";
const ipAzar = () => `10.7.${crypto.randomInt(250)}.${crypto.randomInt(250)}`;
const hoyMx = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
const enDias = (n) => new Date(Date.parse(hoyMx()) + n * 864e5).toISOString().slice(0, 10);
let ajustesOriginales, admin, comun, comunId, diseno, jpg, png;
const subidasCreadas = new Set();

function llamar(fn, cuerpo, { metodo = "POST", origen = ORIGEN, ip = ipAzar(), headers = {} } = {}) {
  return new Promise((resolver) => {
    const res = {
      statusCode: 200, setHeader() {}, status(c) { this.statusCode = c; return this; },
      json(c) { resolver({ status: this.statusCode, cuerpo: c }); return this; },
    };
    fn({ method: metodo, headers: { origin: origen || undefined, "x-forwarded-for": ip, ...headers }, body: cuerpo }, res);
  });
}
const pedirSubida = (archivos, extra = {}, op = {}) => llamar(referencias, { turnstile: "XXXX.DUMMY.TOKEN.XXXX", archivos, ...extra }, op);
const subirA = (url, buf, tipo = "image/jpeg") => fetch(url, { method: "PUT", headers: { "Content-Type": tipo }, body: buf });
const pastel = (extra = {}) => ({
  tipo: "pastel", nombre: `${MARCA} Lucía`, telefono: `288${crypto.randomInt(1e6, 9e6)}`, fecha: enDias(5), franja: "10:00-12:00",
  entrega: "recoger", aviso_privacidad: true, turnstile: "XXXX.DUMMY.TOKEN.XXXX",
  cotizacion: { resumen: "Pastel Mediano (15 personas) · Pan: Vainilla", tamano: "Mediano", cambios: "Que diga Feliz cumple" }, ...extra,
});

/** Pide una subida y sube las fotos. Devuelve la respuesta de /api/referencias. */
async function subidaCompleta(n = 2, ip = ipAzar()) {
  const r = await pedirSubida(Array.from({ length: n }, () => ({ tipo: "image/jpeg", tamano: jpg.length })), {}, { ip });
  assert.equal(r.status, 201, JSON.stringify(r.cuerpo));
  subidasCreadas.add(r.cuerpo.subida);
  for (const f of r.cuerpo.fotos) {
    const s = await subirA(f.url, jpg);
    assert.equal(s.status, 200, `subida firmada: ${await s.text()}`);
  }
  return r.cuerpo;
}

before(async () => {
  jpg = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#e8c4b0" } }).jpeg().toBuffer();
  png = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#e8c4b0" } }).png().toBuffer();
  ({ data: ajustesOriginales } = await servicio.from("ajustes").select("*").eq("id", 1).single());
  const dia = { abre: "08:00", cierra: "20:00" };
  await servicio.from("ajustes").update({
    horario: { lunes: dia, martes: dia, miercoles: dia, jueves: dia, viernes: dia, sabado: dia, domingo: dia },
    cerrado: false, dias_anticipacion: 3, capacidad_por_dia: null,
  }).eq("id", 1);
  const { data: cats } = await servicio.from("productos").select("id, slug, nombre, foto, categoria:categorias!inner(slug, visible)")
    .eq("visible", true).eq("categoria.slug", "pasteles").limit(1);
  diseno = cats[0];
  assert.ok(diseno, "hay al menos un pastel visible en dev");

  admin = createClient(dev.url, dev.publishable, opciones);
  const { error } = await admin.auth.signInWithPassword({ email: dev.env.TEST_ADMIN_EMAIL, password: dev.env.TEST_ADMIN_PASSWORD });
  if (error) throw new Error(`No se pudo iniciar sesión con la cuenta de pruebas: ${error.message}`);
  const email = `prueba-noadmin-${crypto.randomUUID().slice(0, 8)}@example.com`;
  const password = crypto.randomBytes(18).toString("base64url");
  const { data, error: e1 } = await servicio.auth.admin.createUser({ email, password, email_confirm: true });
  if (e1) throw e1;
  comunId = data.user.id;
  comun = createClient(dev.url, dev.publishable, opciones);
  await comun.auth.signInWithPassword({ email, password });
});

after(async () => {
  await servicio.from("pedidos").delete().like("cliente", `${MARCA}%`);
  await servicio.from("pedidos").delete().eq("cliente", "Cliente anonimizado").like("descripcion", `%${MARCA}%`);
  const { data: filas } = await servicio.from("fotos_referencia").select("ruta").in("subida", [...subidasCreadas]);
  const rutas = [...new Set([...(filas || []).map((f) => f.ruta), ...[...subidasCreadas].flatMap((s) => [1, 2, 3].map((n) => `${s}/${n}.jpg`))])];
  if (rutas.length) await servicio.storage.from("referencias").remove(rutas);
  await servicio.from("fotos_referencia").delete().in("subida", [...subidasCreadas]);
  if (comunId) await servicio.auth.admin.deleteUser(comunId);
  const { id, actualizado_en, ...aj } = ajustesOriginales;
  await servicio.from("ajustes").update(aj).eq("id", 1);
});

describe("/api/referencias", () => {
  test("solo POST, solo desde el sitio y solo imágenes válidas (máx. 3, JPG/WebP, 3 MB)", async () => {
    const una = [{ tipo: "image/jpeg", tamano: 1000 }];
    assert.equal((await pedirSubida(una, {}, { metodo: "GET" })).status, 405);
    assert.equal((await pedirSubida(una, {}, { origen: "https://otro-sitio.com" })).status, 403);
    for (const archivos of [[], Array(4).fill(una[0]), [{ tipo: "image/png", tamano: 1000 }], [{ tipo: "image/jpeg", tamano: 3 * 1024 * 1024 + 1 }], [{ tipo: "text/html", tamano: 10 }], "x"]) {
      const r = await pedirSubida(archivos);
      assert.equal(r.status, 400, JSON.stringify(archivos).slice(0, 60));
      assert.match(r.cuerpo.mensaje, /3 fotos/);
    }
  });

  test("sin Turnstile no entrega URLs", async () => {
    process.env.TURNSTILE_SECRET_KEY = TURNSTILE_NO;
    const r = await pedirSubida([{ tipo: "image/jpeg", tamano: 1000 }]);
    process.env.TURNSTILE_SECRET_KEY = TURNSTILE_OK;
    assert.equal(r.status, 403);
    assert.equal(r.cuerpo.codigo, "verificacion");
    assert.ok(!r.cuerpo.fotos);
  });

  test("entrega una URL firmada por foto y el bucket solo acepta imágenes de hasta 3 MB", async () => {
    const r = await pedirSubida([{ tipo: "image/jpeg", tamano: jpg.length }, { tipo: "image/webp", tamano: 5000 }]);
    assert.equal(r.status, 201, JSON.stringify(r.cuerpo));
    subidasCreadas.add(r.cuerpo.subida);
    assert.deepEqual(r.cuerpo.fotos.map((f) => f.ruta), [`${r.cuerpo.subida}/1.jpg`, `${r.cuerpo.subida}/2.webp`]);
    assert.match(r.cuerpo.pase, /^\d{13}\./);
    assert.equal((await subirA(r.cuerpo.fotos[0].url, jpg)).status, 200, "sube el JPEG");
    assert.notEqual((await subirA(r.cuerpo.fotos[1].url, png, "image/png")).status, 200, "un PNG se rechaza");
    assert.notEqual((await subirA(r.cuerpo.fotos[1].url, Buffer.alloc(3 * 1024 * 1024 + 10, 1), "image/webp")).status, 200, "más de 3 MB se rechaza");
    assert.notEqual((await subirA(r.cuerpo.fotos[0].url, jpg)).status, 200, "no se puede reemplazar una foto ya subida");
  });

  test("límite: la 5.ª subida en una hora desde la misma conexión se rechaza", async () => {
    const ip = ipAzar();
    for (let i = 0; i < 4; i++) {
      const r = await pedirSubida([{ tipo: "image/jpeg", tamano: 1000 }], {}, { ip });
      assert.equal(r.status, 201);
      subidasCreadas.add(r.cuerpo.subida);
    }
    const r = await pedirSubida([{ tipo: "image/jpeg", tamano: 1000 }], {}, { ip });
    assert.equal(r.status, 429);
    assert.match(r.cuerpo.mensaje, /WhatsApp/);
  });
});

describe("Bucket privado referencias", () => {
  let ruta;
  before(async () => { ruta = (await subidaCompleta(1)).fotos[0].ruta; });

  test("el bucket es privado", async () => {
    const { data } = await servicio.storage.getBucket("referencias");
    assert.equal(data.public, false);
    const r = await fetch(`${dev.url}/storage/v1/object/public/referencias/${ruta}`);
    assert.notEqual(r.status, 200, "no hay URL pública");
  });

  test("el público (anon) no puede leer, listar, firmar ni subir", async () => {
    assert.equal((await publico.storage.from("referencias").download(ruta)).data, null);
    const { data: lista } = await publico.storage.from("referencias").list(ruta.split("/")[0]);
    assert.equal((lista || []).length, 0);
    assert.notEqual((await publico.storage.from("referencias").createSignedUrl(ruta, 60)).error, null);
    assert.notEqual((await publico.storage.from("referencias").upload(`${crypto.randomUUID()}/1.jpg`, jpg, { contentType: "image/jpeg" })).error, null);
    assert.notEqual((await publico.storage.from("referencias").createSignedUploadUrl(`${crypto.randomUUID()}/1.jpg`)).error, null);
    // Tampoco la tabla de registro
    const { data: filas } = await publico.from("fotos_referencia").select("ruta").limit(1);
    assert.equal((filas || []).length, 0);
  });

  test("una cuenta que no es admin tampoco puede leerlas", async () => {
    assert.equal((await comun.storage.from("referencias").download(ruta)).data, null);
    assert.notEqual((await comun.storage.from("referencias").createSignedUrl(ruta, 60)).error, null);
  });

  test("la admin las ve con una URL firmada de corta duración (y puede descargarla)", async () => {
    const { data, error } = await admin.storage.from("referencias").createSignedUrl(ruta, 300, { download: "referencia-1.jpg" });
    assert.equal(error, null);
    const r = await fetch(data.signedUrl);
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-disposition") || "", /attachment/);
    assert.notEqual((await admin.storage.from("referencias").upload(`${crypto.randomUUID()}/1.jpg`, jpg, { contentType: "image/jpeg" })).error, null, "ni la admin sube directo");
  });
});

describe("Pedido con diseño del catálogo y fotos", () => {
  let subida, folio, token;

  test("con el pase de /api/referencias no pide otra verificación y guarda diseño y fotos", async () => {
    subida = await subidaCompleta(2);
    process.env.TURNSTILE_SECRET_KEY = TURNSTILE_NO; // el pase reemplaza a la segunda verificación
    const r = await llamar(pedido, pastel({
      diseno: `pasteles/${diseno.slug}`, pase: subida.pase, turnstile: undefined,
      referencias: { subida: subida.subida, rutas: subida.fotos.map((f) => f.ruta) },
    }));
    process.env.TURNSTILE_SECRET_KEY = TURNSTILE_OK;
    assert.equal(r.status, 201, JSON.stringify(r.cuerpo));
    assert.equal(r.cuerpo.fotos, 2);
    assert.equal(r.cuerpo.diseno, diseno.nombre);
    ({ folio, token } = r.cuerpo);
    const { data } = await servicio.from("pedidos").select("id, diseno, fotos_cliente, producto_id, cotizacion").eq("folio", folio).single();
    assert.equal(data.diseno.slug, diseno.slug);
    assert.equal(data.diseno.url, `/catalogo/pasteles/${diseno.slug}`);
    assert.equal(data.diseno.foto, diseno.foto);
    assert.equal(data.producto_id, diseno.id);
    assert.deepEqual(data.fotos_cliente, subida.fotos.map((f) => f.ruta));
    assert.equal(data.cotizacion.cambios, "Que diga Feliz cumple");
    const { data: filas } = await servicio.from("fotos_referencia").select("pedido_id").eq("subida", subida.subida);
    assert.ok(filas.every((f) => f.pedido_id === data.id));
  });

  test("las mismas fotos no sirven para otro pedido (y no se crea nada)", async () => {
    const r = await llamar(pedido, pastel({ pase: subida.pase, referencias: { subida: subida.subida, rutas: subida.fotos.map((f) => f.ruta) } }));
    assert.equal(r.status, 409);
    assert.equal(r.cuerpo.codigo, "fotos_invalidas");
    const { data } = await servicio.from("pedidos").select("id").like("cliente", `${MARCA}%`);
    assert.equal(data.length, 1);
  });

  test("fotos que no se subieron o de otra subida: se rechaza", async () => {
    const r1 = await pedirSubida([{ tipo: "image/jpeg", tamano: 1000 }]);
    subidasCreadas.add(r1.cuerpo.subida);
    let r = await llamar(pedido, pastel({ pase: r1.cuerpo.pase, referencias: { subida: r1.cuerpo.subida, rutas: [r1.cuerpo.fotos[0].ruta] } }));
    assert.equal(r.cuerpo.codigo, "fotos_invalidas", "sin archivo en Storage");
    const otra = await subidaCompleta(1);
    r = await llamar(pedido, pastel({ pase: r1.cuerpo.pase, referencias: { subida: r1.cuerpo.subida, rutas: [otra.fotos[0].ruta] } }));
    assert.equal(r.cuerpo.codigo, "fotos_invalidas", "ruta de otra subida");
  });

  test("un pase falso no evita Turnstile", async () => {
    const otra = await subidaCompleta(1);
    process.env.TURNSTILE_SECRET_KEY = TURNSTILE_NO;
    const r = await llamar(pedido, pastel({ pase: `${Date.now() + 60000}.falso`, referencias: { subida: otra.subida, rutas: [otra.fotos[0].ruta] } }));
    process.env.TURNSTILE_SECRET_KEY = TURNSTILE_OK;
    assert.equal(r.status, 403);
    assert.equal(r.cuerpo.codigo, "verificacion");
  });

  test("solo diseño (sin fotos) y diseño inexistente: el pedido se crea igual", async () => {
    let r = await llamar(pedido, pastel({ diseno: `pasteles/${diseno.slug}` }));
    assert.equal(r.status, 201, JSON.stringify(r.cuerpo));
    let { data } = await servicio.from("pedidos").select("diseno, fotos_cliente").eq("folio", r.cuerpo.folio).single();
    assert.equal(data.diseno.nombre, diseno.nombre);
    assert.deepEqual(data.fotos_cliente, []);
    r = await llamar(pedido, pastel({ diseno: "pasteles/no-existe-este-diseno" }));
    assert.equal(r.status, 201);
    ({ data } = await servicio.from("pedidos").select("diseno").eq("folio", r.cuerpo.folio).single());
    assert.equal(data.diseno, null);
  });

  test("el seguimiento muestra el diseño del catálogo pero NO las fotos del cliente", async () => {
    const { data } = await publico.rpc("seguimiento_pedido", { p_token: token });
    assert.equal(data.folio, folio);
    assert.equal(data.diseno.nombre, diseno.nombre);
    assert.equal(data.diseno.url, `/catalogo/pasteles/${diseno.slug}`);
    const texto = JSON.stringify(data);
    assert.ok(!texto.includes(subida.subida), "sin rutas de las fotos");
    assert.ok(!/fotos_cliente|referencias/.test(texto));
  });

  test("el público no puede crear pedidos con referencias directamente", async () => {
    const { error } = await publico.rpc("crear_pedido_con_referencias", { p: {}, p_ip_hash: "x", p_telefono_hash: "y" });
    assert.notEqual(error, null);
    const { error: e2 } = await publico.rpc("registrar_subida_referencias", { p_subida: crypto.randomUUID(), p_rutas: [], p_ip_hash: "x" });
    assert.notEqual(e2, null);
  });
});

describe("Limpieza (/api/limpiar-referencias)", () => {
  test("solo con el secreto", async () => {
    assert.equal((await llamar(limpieza, {}, { headers: {} })).status, 401);
    assert.equal((await llamar(limpieza, {}, { headers: { authorization: "Bearer otro" } })).status, 401);
  });

  test("borra las huérfanas de más de 24 h y conserva las de pedidos", async () => {
    const huerfana = await subidaCompleta(1);
    const reciente = await subidaCompleta(1);
    const conPedido = await subidaCompleta(1);
    const r = await llamar(pedido, pastel({ pase: conPedido.pase, referencias: { subida: conPedido.subida, rutas: [conPedido.fotos[0].ruta] } }));
    assert.equal(r.status, 201, JSON.stringify(r.cuerpo));
    // Se "envejece" la huérfana y también la del pedido
    const ayer = new Date(Date.now() - 25 * 3600e3).toISOString();
    await servicio.from("fotos_referencia").update({ creado_en: ayer }).in("subida", [huerfana.subida, conPedido.subida]);
    const res = await llamar(limpieza, {}, { headers: { authorization: `Bearer ${process.env.RECORDATORIOS_SECRET}` } });
    assert.equal(res.status, 200, JSON.stringify(res.cuerpo));
    assert.ok(res.cuerpo.borradas >= 1);
    const existe = async (ruta) => !!(await servicio.storage.from("referencias").download(ruta)).data;
    assert.equal(await existe(huerfana.fotos[0].ruta), false, "huérfana borrada");
    assert.equal((await servicio.from("fotos_referencia").select("ruta").eq("subida", huerfana.subida)).data.length, 0);
    assert.equal(await existe(reciente.fotos[0].ruta), true, "la reciente sigue (aún puede usarse)");
    assert.equal(await existe(conPedido.fotos[0].ruta), true, "la del pedido sigue");
  });

  test("al anonimizar el pedido (12 meses) se borran sus fotos", async () => {
    const s = await subidaCompleta(1);
    const r = await llamar(pedido, pastel({ pase: s.pase, cotizacion: { resumen: `Pastel ${MARCA}` }, referencias: { subida: s.subida, rutas: [s.fotos[0].ruta] } }));
    assert.equal(r.status, 201, JSON.stringify(r.cuerpo));
    await servicio.from("pedidos").update({ estado: "entregado", fecha: "2020-01-15" }).eq("folio", r.cuerpo.folio);
    const { error } = await servicio.rpc("anonimizar_pedidos_viejos");
    assert.equal(error, null);
    const { data } = await servicio.from("pedidos").select("cliente, fotos_cliente, anonimizado_en").eq("folio", r.cuerpo.folio).single();
    assert.equal(data.cliente, "Cliente anonimizado");
    assert.deepEqual(data.fotos_cliente, []);
    await llamar(limpieza, {}, { headers: { authorization: `Bearer ${process.env.RECORDATORIOS_SECRET}` } });
    assert.equal((await servicio.storage.from("referencias").download(s.fotos[0].ruta)).data, null, "archivo borrado");
    assert.equal((await servicio.from("fotos_referencia").select("ruta").eq("subida", s.subida)).data.length, 0);
  });

  test("borrar un pedido deja sus fotos como huérfanas", async () => {
    const s = await subidaCompleta(1);
    const r = await llamar(pedido, pastel({ pase: s.pase, referencias: { subida: s.subida, rutas: [s.fotos[0].ruta] } }));
    await servicio.from("pedidos").delete().eq("folio", r.cuerpo.folio);
    const { data } = await servicio.from("fotos_referencia").select("pedido_id").eq("subida", s.subida).single();
    assert.equal(data.pedido_id, null);
  });
});
