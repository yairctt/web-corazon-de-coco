// Pedir un pastel basado en un diseño del catálogo y/o en fotos del cliente, a 390 px, SOLO contra Supabase dev.
//  - Catálogo: "Pedir este diseño" en el modal y en la página de producto (solo Pasteles) -> /disenar precargado.
//  - /disenar: tarjeta "Diseño de referencia", "Cargar este estilo", hasta 3 fotos comprimidas, cambios.
//  - Pedido con fotos (/api/referencias + subida firmada + /api/pedido con pase), WhatsApp, seguimiento sin fotos.
//  - Panel: fotos en grande en la bandeja y en el detalle (URLs firmadas) y visor con "Descargar".
// Uso: node tests/e2e/referencias.mjs <dist> [capturas] [--webkit]
//   --webkit: WebKit de Playwright con perfil de iPhone (lo más cercano a Safari en este equipo).
// En los dos casos se simula también que el navegador no sabe codificar WebP (Safari): las fotos se suben en JPEG.
import fs from "node:fs";
import crypto from "node:crypto";
import sharp from "sharp";
import { chromium, webkit, devices } from "playwright-core";
import { createClient } from "@supabase/supabase-js";
import { startServer, CHROME, exigirDistDev, tocarApagado } from "./_comun.mjs";
import { proyecto, leerEnv } from "../../scripts/lib/entorno.mjs";

const args = process.argv.slice(2);
const conWebkit = args.includes("--webkit");
const [root = "dist", out] = args.filter((a) => !a.startsWith("--"));
if (out) fs.mkdirSync(out, { recursive: true });
const dev = proyecto("dev");
exigirDistDev(root, new URL(dev.url).hostname.split(".")[0]);
const servicio = createClient(dev.url, dev.secret, { auth: { persistSession: false } });
const MARCA = `Prueba Ref ${crypto.randomUUID().slice(0, 6).replace(/\d/g, (d) => "ghijklmnop"[d])}`; // solo letras: es un nombre válido
const telefono = () => `288${crypto.randomInt(1000000, 9999999)}`;
let fallos = 0;
const ok = (c, m) => { console.log(`${c ? "  OK  " : "  FALLA"} ${m}`); if (!c) fallos++; };

// Límites por conexión (pedidos y subidas de fotos): se limpian las huellas de la conexión local (solo dev)
const sal = leerEnv().HASH_SALT;
const huellasLocales = ["127.0.0.1", "::ffff:127.0.0.1", "::1"].map((ip) => crypto.createHmac("sha256", sal).update(`ip:${ip}`).digest("base64url"));
async function limpiarLimites() {
  await servicio.from("intentos_pedido").delete().in("ip_hash", huellasLocales);
  const { data } = await servicio.from("fotos_referencia").select("ruta").in("ip_hash", huellasLocales).is("pedido_id", null);
  if (data && data.length) {
    await servicio.storage.from("referencias").remove(data.map((f) => f.ruta));
    await servicio.from("fotos_referencia").delete().in("ruta", data.map((f) => f.ruta));
  }
}
await limpiarLimites();

// Ajustes de prueba (se restauran al final)
const { data: ajustesOriginales } = await servicio.from("ajustes").select("*").eq("id", 1).single();
const dia = { abre: "00:30", cierra: "23:59" };
await servicio.from("ajustes").update({
  horario: { lunes: dia, martes: dia, miercoles: dia, jueves: dia, viernes: dia, sabado: dia, domingo: dia },
  cerrado: false, domicilio_activo: true, dias_anticipacion: 3, capacidad_por_dia: null,
}).eq("id", 1);

// Fotos de prueba: una grande y con mucho detalle (3000×2000, varios MB) para comprobar la compresión, y una PNG
const carpeta = fs.mkdtempSync(`${process.env.TEMP || "/tmp"}/cdc-ref-`);
const grande = `${carpeta}/grande.jpg`, png = `${carpeta}/foto.png`, texto = `${carpeta}/no-es-foto.txt`;
await sharp({ create: { width: 3000, height: 2000, channels: 3, background: "#e8c4b0", noise: { type: "gaussian", mean: 128, sigma: 60 } } }).jpeg({ quality: 95 }).toFile(grande);
await sharp({ create: { width: 900, height: 1200, channels: 4, background: { r: 46, g: 64, b: 87, alpha: 0.5 } } }).png().toFile(png);
fs.writeFileSync(texto, "hola");
ok(fs.statSync(grande).size > 3 * 1024 * 1024, `foto de prueba de ${(fs.statSync(grande).size / 1048576).toFixed(1)} MB (más que el límite del bucket)`);

const srv = await startServer(root, 5340, { api: true });
const B = `http://127.0.0.1:${srv.puerto}`;
const br = conWebkit ? await webkit.launch() : await chromium.launch({ executablePath: CHROME });
const ctx = await br.newContext(conWebkit
  ? { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } }
  : { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await ctx.route(/google-analytics\.com|analytics\.google\.com|google\.com\/(g|ccm)\/collect|googletagmanager\.com\/(g|td)\//, (r) => r.abort());
if (conWebkit) {
  // WebKit aplica "upgrade-insecure-requests" también a http://127.0.0.1 (Chrome no): en el servidor local se quita
  // esa directiva de la CSP del HTML; en producción todo es https y no hace falta.
  await ctx.route((u) => u.href.startsWith(B), async (route) => {
    if (route.request().resourceType() !== "document") return route.continue();
    const r = await route.fetch();
    const html = (await r.text()).replace(/\s*upgrade-insecure-requests;?/g, "");
    return route.fulfill({ response: r, body: html });
  });
}
await ctx.addInitScript(() => {
  document.addEventListener("securitypolicyviolation", (e) => console.log(`CSP ${e.violatedDirective} ${e.blockedURI}`));
  // Como Safari: <canvas> no sabe codificar WebP (devuelve PNG)
  const original = HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob = function (cb, tipo, calidad) { return original.call(this, cb, tipo === "image/webp" ? "image/png" : tipo, calidad); };
});
const p = await ctx.newPage();
const csp = [], errores = [], pedidas = [];
p.on("console", (m) => { if (m.text().startsWith("CSP ")) csp.push(m.text()); });
p.on("pageerror", (e) => errores.push(e.message));
p.on("request", (r) => pedidas.push(r.url()));
const shot = (n) => out && p.screenshot({ path: `${out}/${conWebkit ? "webkit-" : ""}${n}.png` });
const esperar = async (fn, ms = 15000) => { for (let t = 0; t < ms; t += 250) { if (await fn().catch(() => false)) return true; await p.waitForTimeout(250); } return false; };

async function llenarYEnviar() {
  await p.locator('#pedidoFranjas input[name="franja"]').first().waitFor({ timeout: 15000 });
  await p.fill('input[name="nombre"]', `${MARCA} Cliente`);
  await p.fill('input[name="telefono"]', telefono());
  await p.check('input[name="aviso_privacidad"]');
  await esperar(() => p.locator('#pedidoTurnstile input[name="cf-turnstile-response"]').evaluateAll((els) => els.some((e) => e.value)), 30000);
  await tocarApagado(p, "#pedidoEnviar"); // puede estar apagado (aria-disabled)
  await p.locator(".pedido-folio").waitFor({ timeout: 45000 });
  return (await p.textContent(".pedido-folio")).trim();
}
const calendarioListo = () => esperar(() => p.evaluate(() => document.documentElement.dataset.cdcCalendario === "ok"));

let folioFotos = null, folioInspiracion = null;
try {
  // ---------------------------------------------------------------- Catálogo: modal
  await p.goto(B + "/catalogo", { waitUntil: "load" });
  await p.locator("#cupcakes a.boutique-product-card").first().click();
  await p.locator("#modalProducto.show").waitFor();
  ok(await p.locator("#modalPedirDiseno").isHidden(), "modal de Cupcakes: sin “Pedir este diseño”");
  ok(await p.locator("#modalWhatsapp.btn-primary-custom").isVisible(), "modal de Cupcakes: “Pedir por WhatsApp” sigue siendo el principal");
  await p.click(".boutique-modal-close");
  await p.locator("#modalProducto.show").waitFor({ state: "detached" }).catch(() => {});
  await p.waitForTimeout(400);
  const tarjeta = p.locator("#pasteles a.boutique-product-card").first();
  const nombre = await tarjeta.getAttribute("data-nombre");
  const slug = (await tarjeta.getAttribute("href")).split("/").pop();
  await tarjeta.click();
  await p.locator("#modalPedirDiseno:visible").waitFor();
  ok((await p.getAttribute("#modalPedirDiseno", "href")) === `/disenar?diseno=pasteles/${slug}`, "modal de Pasteles: “Pedir este diseño” lleva a /disenar con el diseño");
  ok(await p.locator("#modalWhatsapp.btn-outline-custom").isVisible(), "modal de Pasteles: WhatsApp queda como secundario");
  await shot("modal-pastel");
  await p.click("#modalPedirDiseno");
  await p.waitForURL(/\/disenar\?diseno=/);
  await p.locator("#referenciaDiseno:not([hidden])").waitFor({ timeout: 10000 });
  ok((await p.textContent("#referenciaDiseno")).includes(`Estás pidiendo un pastel basado en: ${nombre}`), `/disenar: aviso visible “Estás pidiendo un pastel basado en: ${nombre}”`);
  ok(/\/images\/.+\.webp$/.test(await p.getAttribute("#referenciaDisenoImg", "src")), "la tarjeta muestra la foto del diseño");
  ok((await p.textContent("#resumenDiseno")).includes(nombre), "el resumen muestra el diseño");
  await shot("disenar-desde-catalogo");

  // ---------------------------------------------------------------- Fotos: límite de 3, compresión, quitar
  await p.setInputFiles("#refInput", [grande, png, grande, grande]);
  await esperar(async () => (await p.locator(".ref-foto:not(.procesando)").count()) === 3, 30000);
  ok((await p.locator(".ref-foto").count()) === 3, "con 4 fotos elegidas se quedan 3 (máximo)");
  ok(await p.locator("#refAgregar").isHidden(), "con 3 fotos ya no se ofrece subir más");
  ok((await p.textContent("#refEstado")).includes("Solo caben 3"), "avisa que solo caben 3");
  await p.click('.ref-foto [data-builder="quitar-foto"] >> nth=2');
  ok((await p.locator(".ref-foto").count()) === 2 && (await p.locator("#refAgregar").isVisible()), "“Quitar” elimina una foto y vuelve a aparecer “Sube tu foto”");
  await p.setInputFiles("#refInput", [texto]);
  await esperar(async () => (await p.locator("#refEstado.error").count()) === 1, 10000);
  ok((await p.locator(".ref-foto").count()) === 2, "un archivo que no es foto no se agrega (y se avisa)");
  await p.fill("#builderCambios", "Con el nombre Sofía y en tonos azules");
  ok((await p.textContent("#resumenFotos")).includes("2 fotos"), "el resumen cuenta las fotos");
  const waDirecto = decodeURIComponent(await p.getAttribute("#btnCotizarPastelWa", "href"));
  ok(waDirecto.includes(`Basado en el diseño: ${nombre} (https://www.corazondcoco.com/catalogo/pasteles/${slug})`), "WhatsApp directo: enlace al diseño del catálogo");
  ok(waDirecto.includes("Te envío 2 fotos de referencia") && waDirecto.includes("Sofía"), "WhatsApp directo: menciona las 2 fotos y los cambios");
  await shot("disenar-fotos");

  // ---------------------------------------------------------------- Enviar con fotos
  await calendarioListo();
  await p.click("#btnEnviarPedidoPastel", { force: true }); // puede estar apagado (aria-disabled)
  await p.locator(".pedido-fecha-fija").waitFor({ timeout: 15000 });
  ok((await p.textContent(".pedido-referencias")).includes(`Basado en: ${nombre}`) && (await p.locator(".pedido-fotos img").count()) === 2, "el formulario muestra el diseño y las 2 fotos");
  const antes = pedidas.length;
  folioFotos = await llenarYEnviar();
  ok(/^CC-\d{4,}$/.test(folioFotos), `pedido con fotos: folio ${folioFotos}`);
  const nuevas = pedidas.slice(antes);
  ok(nuevas.some((u) => u.endsWith("/api/referencias")) && nuevas.filter((u) => /\/storage\/v1\/object\/upload\/sign\/referencias\//.test(u)).length === 2, "las fotos se subieron con 2 URLs firmadas");
  ok((await p.textContent(".pedido-confirmacion")).includes("Recibimos tus 2 fotos"), "la confirmación dice que recibimos las fotos");
  const waConf = decodeURIComponent(await p.getAttribute(".pedido-wa", "href"));
  ok(waConf.includes("Envié 2 fotos de referencia") && waConf.includes(`/catalogo/pasteles/${slug}`), "WhatsApp de confirmación: “Envié 2 fotos de referencia” y enlace al diseño");
  await shot("confirmacion-fotos");
  const { data: pf } = await servicio.from("pedidos").select("id, diseno, fotos_cliente, cotizacion, token_seguimiento").eq("folio", folioFotos).single();
  ok(pf.diseno && pf.diseno.slug === slug && pf.diseno.nombre === nombre, "guardado: diseño del catálogo (slug y nombre)");
  ok(pf.fotos_cliente.length === 2 && pf.fotos_cliente.every((r) => /\.jpg$/.test(r)), "guardado: 2 fotos en JPEG (navegador sin WebP, como Safari)");
  ok(pf.cotizacion.cambios === "Con el nombre Sofía y en tonos azules", "guardado: los cambios pedidos");
  for (const ruta of pf.fotos_cliente) {
    const { data } = await servicio.storage.from("referencias").download(ruta);
    const buf = Buffer.from(await data.arrayBuffer());
    const meta = await sharp(buf).metadata();
    ok(Math.max(meta.width, meta.height) <= 1600 && buf.length <= 1.1 * 1024 * 1024, `foto comprimida en el navegador: ${meta.width}×${meta.height}, ${(buf.length / 1024).toFixed(0)} KB`);
  }

  // ---------------------------------------------------------------- Seguimiento: diseño sí, fotos no
  const antesSeg = pedidas.length;
  await p.goto(`${B}/pedido/${pf.token_seguimiento}`, { waitUntil: "load" });
  await p.locator(".seguimiento-diseno").waitFor({ timeout: 15000 });
  ok((await p.textContent(".seguimiento-diseno")).includes(nombre), "seguimiento: muestra el diseño del catálogo");
  const html = await p.content();
  ok(!html.includes(pf.fotos_cliente[0].split("/")[0]) && !pedidas.slice(antesSeg).some((u) => /referencias/.test(u)), "seguimiento: no muestra ni pide las fotos del cliente");
  await shot("seguimiento-diseno");

  // ---------------------------------------------------------------- Página de producto
  await p.goto(`${B}/catalogo/pasteles/${slug}`, { waitUntil: "load" });
  ok((await p.getAttribute(".producto-detalle [data-pedir-diseno]", "href")) === `/disenar?diseno=pasteles/${slug}`, "página de producto (Pasteles): “Pedir este diseño”");
  ok(await p.locator('.producto-detalle a[data-wa-origen="producto"].btn-outline-custom').isVisible(), "página de producto: WhatsApp como secundario");
  await shot("producto-pastel");
  const otro = await servicio.from("productos").select("slug, categoria:categorias!inner(slug)").eq("visible", true).eq("categoria.slug", "cupcakes").limit(1);
  await p.goto(`${B}/catalogo/cupcakes/${otro.data[0].slug}`, { waitUntil: "load" });
  ok((await p.locator("[data-pedir-diseno]").count()) === 0 && await p.locator('a[data-wa-origen="producto"].btn-primary-custom').isVisible(), "página de producto (Cupcakes): solo WhatsApp");

  // ---------------------------------------------------------------- Inspiración: "Cargar este estilo"
  await p.goto(B + "/disenar", { waitUntil: "load" });
  ok(await p.locator("#referenciaDiseno").isHidden(), "/disenar sin diseño: la tarjeta no aparece");
  await p.click('[data-accion="precargar-diseno"][data-ref="pasteles/pastel-stitch"]');
  await p.locator("#referenciaDiseno:not([hidden])").waitFor({ timeout: 10000 });
  ok((await p.textContent("#referenciaDisenoNombre")).trim() === "Pastel Stitch", "“Cargar este estilo” llena la tarjeta con el diseño");
  ok(await p.locator('.builder-tamano-card.active[data-tamano="grande"]').count() === 1 && await p.locator('.builder-relleno-pill.active[data-relleno="Fresas frescas con crema"]').count() === 1, "…y también tamaño, sabor y relleno");
  ok(new URL(p.url()).searchParams.get("diseno") === "pasteles/pastel-stitch", "la URL conserva el diseño (?diseno=)");
  await shot("inspiracion");
  await p.click('[data-builder="quitar-diseno"]');
  ok(await p.locator("#referenciaDiseno").isHidden() && !new URL(p.url()).searchParams.get("diseno"), "“Quitar” borra el diseño de la tarjeta y de la URL");
  await p.click('[data-accion="precargar-diseno"][data-ref="pasteles/pastel-con-rosas"]');
  await p.locator("#referenciaDiseno:not([hidden])").waitFor();
  await calendarioListo();
  await p.click("#btnEnviarPedidoPastel", { force: true }); // puede estar apagado (aria-disabled)
  await p.locator(".pedido-fecha-fija").waitFor({ timeout: 15000 });
  folioInspiracion = await llenarYEnviar();
  const { data: pi } = await servicio.from("pedidos").select("diseno, fotos_cliente").eq("folio", folioInspiracion).single();
  ok(pi.diseno && pi.diseno.slug === "pastel-con-rosas" && pi.fotos_cliente.length === 0, `pedido desde inspiración ${folioInspiracion}: con diseño y sin fotos`);
  ok(!decodeURIComponent(await p.getAttribute(".pedido-wa", "href")).includes("foto"), "sin fotos, el WhatsApp no menciona fotos");

  // ---------------------------------------------------------------- ?diseno= inválido o inexistente
  await p.goto(B + "/disenar?diseno=pasteles/no-existe-este", { waitUntil: "load" });
  await p.waitForTimeout(1200);
  ok(await p.locator("#referenciaDiseno").isHidden() && !new URL(p.url()).searchParams.get("diseno"), "un diseño que no existe se ignora");

  // ---------------------------------------------------------------- Panel
  await p.goto(`${B}/admin/`);
  await p.fill('input[name="correo"]', dev.env.TEST_ADMIN_EMAIL);
  await p.fill('input[name="contrasena"]', dev.env.TEST_ADMIN_PASSWORD);
  await p.click('#form-entrar button[type="submit"]');
  const tarjetaPanel = p.locator("#lista-nuevos .pedido", { hasText: folioFotos });
  await tarjetaPanel.waitFor({ timeout: 20000 });
  await esperar(async () => (await tarjetaPanel.locator(".foto-cliente img[src]").count()) === 2);
  const srcs = await tarjetaPanel.locator(".foto-cliente img").evaluateAll((els) => els.map((e) => e.currentSrc || e.src));
  ok(srcs.length === 2 && srcs.every((s) => /\/storage\/v1\/object\/sign\/referencias\/.+token=/.test(s)), "Hoy: la bandeja de nuevos muestra las 2 fotos con URLs firmadas");
  await tarjetaPanel.scrollIntoViewIfNeeded();
  ok(await esperar(() => tarjetaPanel.locator(".foto-cliente img").evaluateAll((els) => els.every((e) => e.complete && e.naturalWidth > 0))), "…y las fotos cargan");
  ok((await tarjetaPanel.textContent()).includes(nombre), "Hoy: la tarjeta muestra el diseño del catálogo");
  await shot("panel-bandeja");
  await tarjetaPanel.locator("a.cliente").click();
  await p.locator(".resumen-pedido .foto-cliente img[src]").first().waitFor({ timeout: 15000 });
  ok((await p.locator(".resumen-pedido .foto-cliente").count()) === 2, "detalle del pedido: las 2 fotos en grande");
  ok((await p.textContent(".detalles-cotizacion")).includes("Sofía"), "detalle del pedido: los cambios pedidos");
  await p.locator(".resumen-pedido .foto-cliente").first().click();
  await p.locator('.hoja-visor [data-visor="img"][src]').waitFor({ timeout: 10000 });
  ok((await p.textContent(".hoja-visor h2")).includes("Foto 1 de 2"), "tocar una foto abre el visor");
  ok(await p.locator('.hoja-visor [data-visor="descargar"]').isVisible(), "el visor tiene “Descargar”");
  await shot("panel-visor");
  if (!conWebkit) {
    // En Chrome de escritorio no hay hoja de compartir con archivos: se descarga con la URL firmada
    await p.evaluate(() => { navigator.canShare = () => false; });
    const [descarga] = await Promise.all([p.waitForEvent("download", { timeout: 15000 }), p.click('.hoja-visor [data-visor="descargar"]')]);
    ok(/^CC-\d+-foto-1\.jpg$/.test(descarga.suggestedFilename()), `“Descargar” baja la foto (${descarga.suggestedFilename()})`);
  }
  await p.click('.hoja-visor [data-visor="sig"]');
  await esperar(async () => (await p.textContent(".hoja-visor h2")).includes("Foto 2 de 2"));
  ok(true, "el visor pasa a la siguiente foto");
} catch (e) {
  fallos++;
  console.log("  FALLA (excepción):", e.message.split("\n")[0]);
  await shot("error");
  console.log("  error del formulario:", await p.locator("#pedidoError").textContent({ timeout: 1000 }).catch(() => "-"));
} finally {
  const { data: mios } = await servicio.from("pedidos").select("id, fotos_cliente").like("cliente", `${MARCA}%`);
  const rutas = (mios || []).flatMap((x) => x.fotos_cliente || []);
  if (rutas.length) { await servicio.storage.from("referencias").remove(rutas); await servicio.from("fotos_referencia").delete().in("ruta", rutas); }
  await servicio.from("pedidos").delete().like("cliente", `${MARCA}%`);
  await limpiarLimites();
  const { id, actualizado_en, ...aj } = ajustesOriginales;
  await servicio.from("ajustes").update(aj).eq("id", 1);
  fs.rmSync(carpeta, { recursive: true, force: true });
  await br.close();
  srv.close();
}
ok(csp.length === 0, `sin violaciones de CSP${csp.length ? ": " + csp.join(" | ") : ""}`);
ok(errores.length === 0, `sin errores de JS${errores.length ? ": " + errores.join(" | ") : ""}`);
console.log(fallos ? `${fallos} FALLAS` : "TODO OK");
process.exit(fallos ? 1 : 0);
