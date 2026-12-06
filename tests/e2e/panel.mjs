// Pruebas del panel /admin a 390 px contra Supabase DEV (cuenta TEST_ADMIN). Limpia lo que crea.
// Uso: node panel.mjs <dist> [capturas]
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import sharp from "sharp";
import { chromium } from "playwright-core";
import { createClient } from "@supabase/supabase-js";
import { startServer, CHROME } from "./_comun.mjs";
import { proyecto } from "../../scripts/lib/entorno.mjs";

const [root, out] = process.argv.slice(2);
if (out) fs.mkdirSync(out, { recursive: true });
const dev = proyecto("dev");
if (!/jphqquazgszfofqcenjx/.test(dev.url)) throw new Error("Las pruebas solo corren contra dev");
const html = fs.readFileSync(path.join(root, "admin", "index.html"), "utf8");
if (!html.includes(dev.url.replace(/\/$/, ""))) throw new Error("dist/admin no apunta a dev: no se corre la prueba");
const EMAIL = dev.env.TEST_ADMIN_EMAIL, PASS = dev.env.TEST_ADMIN_PASSWORD;
const servicio = createClient(dev.url, dev.secret, { auth: { persistSession: false } });

const srv = await startServer(root, 5300);
const B = "http://127.0.0.1:5300";
const br = await chromium.launch({ executablePath: CHROME });
let fallos = 0;
const ok = (c, m) => { console.log(`${c ? "  OK  " : "  FALLA"} ${m}`); if (!c) fallos++; };
const MARCA = `Prueba Panel ${Date.now().toString(36).replace(/\d/g, (d) => "ghijklmnop"[d])}`; // solo letras: también es un nombre de cliente válido
const fotoJpg = path.join(os.tmpdir(), `${MARCA.replace(/ /g, "-")}.jpg`);
await sharp({ create: { width: 900, height: 600, channels: 3, background: "#d1ab96" } }).jpeg().toFile(fotoJpg);
const ordenDe = async () => JSON.stringify([(await servicio.from("rebanadas").select("id, orden").order("id")).data, (await servicio.from("productos").select("id, orden").order("id")).data]);
const ordenInicial = await ordenDe();
const ordenOriginal = new Map((await servicio.from("rebanadas").select("id, orden")).data.map((r) => [r.id, r.orden]));
const creados = { pedidos: [], rebanadas: [], productos: [], promociones: [], fotos: [], fechas: [] };

const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await ctx.route(/\/api\/publicar/, (r) => r.fulfill({ status: 202, contentType: "application/json", body: '{"ok":true}' }));
const csp = [];
await ctx.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => console.log(`CSP ${e.violatedDirective} ${e.blockedURI}`)));
const p = await ctx.newPage();
const errores = [];
p.on("pageerror", (e) => errores.push(e.message));
p.on("console", (m) => { if (m.type() === "error") console.log("  consola:", m.text().slice(0, 200)); if (m.text().startsWith("CSP ")) csp.push(m.text()); });
const toastCon = async (texto) => { await p.locator(".toast", { hasText: texto }).first().waitFor({ timeout: 10000 }); return true; };
const shot = async (n) => out && p.screenshot({ path: `${out}/${n}.png`, fullPage: true });

try {
  // ---------------------------------------------------------------- Entrar
  await p.goto(B + "/admin/", { waitUntil: "domcontentloaded" });
  await p.locator("#form-entrar").waitFor();
  await shot("01-entrar");
  await p.fill('input[name="correo"]', EMAIL);
  await p.fill('input[name="contrasena"]', "contraseña-incorrecta");
  await p.click('#form-entrar button[type="submit"]');
  await p.locator(".error-campo").waitFor();
  ok((await p.textContent(".error-campo")).includes("no coinciden"), "contraseña incorrecta: mensaje claro");
  await p.fill('input[name="contrasena"]', PASS);
  await p.click('#form-entrar button[type="submit"]');
  await p.locator("#rebanadas-hoy .lista").waitFor({ timeout: 15000 });
  ok(true, "entra y muestra Hoy con rebanadas");
  await p.locator("#entregas .grupo-dia").first().waitFor();
  await shot("02-hoy");

  // Sesión persistente: al recargar sigue dentro
  await p.reload();
  await p.locator("#rebanadas-hoy .lista").waitFor({ timeout: 15000 });
  ok(true, "sesión persistente al recargar");

  // ---------------------------------------------------------------- Hoy: Disponible/Agotado
  const primer = p.locator("[data-rebanada]").first();
  const idReb = await primer.getAttribute("data-rebanada");
  const antes = (await servicio.from("rebanadas").select("disponible").eq("id", idReb).single()).data.disponible;
  await p.locator(".interruptor").first().click();
  await toastCon(antes ? "fuera del menú" : "en el menú");
  let ahora = (await servicio.from("rebanadas").select("disponible").eq("id", idReb).single()).data.disponible;
  ok(ahora === !antes, "interruptor cambia disponible en la base");
  await p.locator(".toast button", { hasText: "Deshacer" }).first().click();
  await p.waitForTimeout(1200);
  ahora = (await servicio.from("rebanadas").select("disponible").eq("id", idReb).single()).data.disponible;
  ok(ahora === antes, "Deshacer regresa el valor");

  // ---------------------------------------------------------------- Pedido nuevo (hoy) + borrador + entregado
  await p.goto(B + "/admin/#/pedidos/nuevo");
  await p.locator("#form-pedido").waitFor();
  await p.click('#form-pedido button[type="submit"]', { force: true }); // apagado (aria-disabled): marca los errores
  ok(await p.locator('[name="cliente"][aria-invalid="true"]').count() === 1, "valida cliente obligatorio");
  await p.fill('[name="cliente"]', MARCA);
  await p.fill('[name="telefono"]', "2881234567");
  await p.fill('[name="descripcion"]', "Pastel de prueba del panel");
  // Borrador: recargar sin guardar recupera lo escrito
  await p.waitForTimeout(500);
  await p.reload();
  await p.locator("#form-pedido").waitFor();
  ok((await p.inputValue('[name="cliente"]')) === MARCA, "borrador: recupera lo escrito al recargar");
  ok(await p.locator(".aviso", { hasText: "Recuperamos" }).count() === 1, "borrador: avisa que lo recuperó");
  const hoyMx = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
  await p.fill('[name="fecha"]', hoyMx);
  await p.fill('[name="hora"]', "17:30");
  await p.click('.segmentos label:has-text("A domicilio")');
  ok(await p.locator("#campo-direccion").isVisible(), "domicilio muestra dirección");
  await p.fill('[name="direccion"]', "Calle de prueba 1");
  await p.fill('[name="total"]', "500");
  await p.fill('[name="anticipo"]', "200");
  ok((await p.textContent("#resta")).includes("300"), "calcula lo que resta por cobrar");
  await shot("03-pedido-form");

  // Sesión vencida a media edición: se pide la contraseña y se guarda sin perder nada
  await p.evaluate(() => localStorage.removeItem("cdc-panel-sesion"));
  await p.click('#form-pedido button[type="submit"]');
  await p.locator(".hoja", { hasText: "Vuelve a entrar" }).waitFor({ timeout: 10000 });
  ok(true, "sesión vencida: pide entrar de nuevo sin salir del formulario");
  await shot("04-reingreso");
  await p.fill('.hoja input[name="contrasena"]', PASS);
  await p.click('.hoja button[type="submit"]');
  await toastCon("Pedido agregado");
  const ped = (await servicio.from("pedidos").select("*").eq("cliente", MARCA)).data;
  creados.pedidos.push(...ped.map((x) => x.id));
  ok(ped.length === 1 && Number(ped[0].total) === 500 && ped[0].entrega === "domicilio" && ped[0].hora === "17:30:00", "pedido guardado con todos sus datos");

  await p.goto(B + "/admin/#/hoy");
  const tarjeta = p.locator(".pedido", { hasText: MARCA });
  await tarjeta.waitFor();
  ok(await tarjeta.locator('a[href*="wa.me/522881234567"]').count() === 1, "botón de WhatsApp al cliente (52 + 10 dígitos)");
  await tarjeta.locator('[data-accion="entregar"]').click();
  await toastCon("entregado");
  ok((await servicio.from("pedidos").select("estado").eq("id", ped[0].id).single()).data.estado === "entregado", "Entregado en un toque desde Hoy");

  // ---------------------------------------------------------------- Lista y total del mes
  await p.goto(B + "/admin/#/pedidos?filtro=hoy");
  await p.locator(".total-mes").waitFor();
  ok((await p.textContent(".total-mes")).includes("$"), "total del mes visible");
  await shot("05-pedidos");

  // ---------------------------------------------------------------- Calendario: bloquear y desbloquear
  const futuro = new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10);
  await servicio.from("fechas_bloqueadas").delete().eq("fecha", futuro);
  await p.goto(B + `/admin/#/pedidos/calendario?mes=${futuro.slice(0, 7)}&dia=${futuro}`);
  await p.locator('[data-accion="bloquear"]').waitFor();
  await p.click('[data-accion="bloquear"]');
  await p.fill('.hoja input[name="motivo"]', MARCA);
  await p.click('.hoja button[type="submit"]');
  await toastCon("Día bloqueado");
  creados.fechas.push(futuro);
  ok((await servicio.from("fechas_bloqueadas").select("motivo").eq("fecha", futuro)).data[0]?.motivo === MARCA, "bloquear fecha");
  const rpc = await createClient(dev.url, dev.publishable).rpc("fechas_no_disponibles", { desde: futuro, hasta: futuro });
  ok((rpc.data || []).includes(futuro), "la fecha bloqueada sale en la RPC pública (cotizador)");
  await shot("06-calendario");
  await p.click('[data-accion="desbloquear"]');
  await toastCon("el día queda normal");
  ok((await servicio.from("fechas_bloqueadas").select("fecha").eq("fecha", futuro)).data.length === 0, "desbloquear fecha");

  // ---------------------------------------------------------------- Rebanada nueva con foto (recorte)
  await p.goto(B + "/admin/#/rebanadas/nueva");
  await p.locator("#form-rebanada").waitFor();
  await p.fill('[name="nombre"]', MARCA);
  await p.fill('[name="precio"]', "45");
  const [chooser] = await Promise.all([p.waitForEvent("filechooser"), p.click('[data-accion="elegir-foto"]')]);
  await chooser.setFiles(fotoJpg);
  await p.locator(".recorte").waitFor();
  await shot("07-recorte");
  // arrastrar y zoom
  const marco = await p.locator(".marco-recorte").boundingBox();
  await p.mouse.move(marco.x + marco.width / 2, marco.y + marco.height / 2);
  await p.mouse.down(); await p.mouse.move(marco.x + marco.width / 2 + 60, marco.y + marco.height / 2, { steps: 5 }); await p.mouse.up();
  await p.locator('.recorte input[type="range"]').fill("40");
  await p.click('.recorte [data-r="listo"]');
  await toastCon("Foto lista");
  const rutaFoto = await p.inputValue('#form-rebanada input[name="foto"]');
  creados.fotos.push(rutaFoto);
  ok(/^rebanadas\/prueba-panel-[a-z0-9-]+-[0-9a-f]{10}\.webp$/.test(rutaFoto), `foto subida como WebP (${rutaFoto})`);
  const meta = await sharp(Buffer.from(await (await fetch(`${dev.url}/storage/v1/object/public/fotos/${rutaFoto}`)).arrayBuffer())).metadata();
  ok(meta.width === meta.height && meta.width <= 1600, `recorte cuadrado (${meta.width}x${meta.height})`);
  await p.click('#form-rebanada button[type="submit"]');
  await toastCon("Guardado");
  const reb = (await servicio.from("rebanadas").select("*").eq("nombre", MARCA)).data;
  creados.rebanadas.push(...reb.map((x) => x.id));
  ok(reb.length === 1 && reb[0].foto === rutaFoto && Number(reb[0].precio) === 45, "rebanada creada con foto y precio");
  await p.locator("#orden-rebanadas").waitFor();
  await shot("08-rebanadas");

  // ---------------------------------------------------------------- Orden: solo se guarda con "Guardar orden"
  const escriturasOrden = [];
  p.on("request", (r) => { if (r.method() === "PATCH" && r.url().includes("/rest/v1/rebanadas") && /"orden"/.test(r.postData() || "")) escriturasOrden.push(r.url()); });
  const ordenBD = async () => (await servicio.from("rebanadas").select("id").order("orden").order("nombre")).data.map((r) => r.id).join();
  const antesOrden = await ordenBD();
  // Desplazar con el dedo sobre la lista, arrastrar con el mouse y teclas de flecha: fuera del modo no hace nada
  const caja1 = await p.locator("#orden-rebanadas li").nth(0).boundingBox();
  await p.mouse.move(caja1.x + 20, caja1.y + 30); await p.mouse.down(); await p.mouse.move(caja1.x + 20, caja1.y + 200, { steps: 8 }); await p.mouse.up();
  await p.touchscreen.tap(caja1.x + 20, caja1.y + 30).catch(() => {});
  await p.goto(B + "/admin/#/rebanadas"); await p.locator("#orden-rebanadas").waitFor();
  await p.locator("#orden-rebanadas a.cuerpo").first().focus(); await p.keyboard.press("ArrowDown"); await p.keyboard.press("ArrowUp"); await p.keyboard.press("ArrowDown");
  await p.waitForTimeout(1200);
  ok(escriturasOrden.length === 0 && (await ordenBD()) === antesOrden, "fuera del modo “Cambiar orden”, arrastrar, tocar o teclas no guardan nada");
  // Cancelar descarta
  await p.click('[data-orden="iniciar"]');
  await p.locator("#orden-rebanadas li").first().locator('[data-mover="1"]').click();
  await p.click('[data-orden="cancelar"]');
  await p.waitForTimeout(800);
  ok(escriturasOrden.length === 0 && (await ordenBD()) === antesOrden, "Cancelar descarta el orden nuevo");
  // Guardar orden: baja la primera fila un lugar
  const ids0 = antesOrden.split(",");
  await p.click('[data-orden="iniciar"]');
  await shot("08b-ordenando");
  await p.locator("#orden-rebanadas li").first().locator('[data-mover="1"]').click();
  await p.click('[data-orden="guardar"]');
  await toastCon("Orden guardado");
  const despues = (await ordenBD()).split(",");
  ok(despues[0] === ids0[1] && despues[1] === ids0[0] && despues.slice(2).join() === ids0.slice(2).join(), "Guardar orden guarda exactamente el movimiento hecho");
  ok(escriturasOrden.length === 2, `solo se escriben las filas que se movieron (${escriturasOrden.length} escrituras)`);
  // se restaura el orden original de dev
  for (const [i, id] of ids0.entries()) await servicio.from("rebanadas").update({ orden: ordenOriginal.get(id) }).eq("id", id);

  // ---------------------------------------------------------------- Producto nuevo + barra de publicar
  await p.goto(B + "/admin/#/catalogo");
  await p.locator("#orden-productos, #lista-productos .lista").first().waitFor();
  await p.goto(B + "/admin/#/catalogo/producto/nuevo");
  await p.locator("#form-producto").waitFor();
  await p.fill('[name="nombre"]', MARCA);
  const [ch2] = await Promise.all([p.waitForEvent("filechooser"), p.click('[data-accion="elegir-foto"]')]);
  await ch2.setFiles(fotoJpg);
  await p.click('.recorte [data-r="listo"]');
  await toastCon("Foto lista");
  creados.fotos.push(await p.inputValue('#form-producto input[name="foto"]'));
  await p.click('#form-producto button[type="submit"]');
  await toastCon("Publicar cambios");
  const prod = (await servicio.from("productos").select("*").eq("nombre", MARCA)).data;
  creados.productos.push(...prod.map((x) => x.id));
  ok(prod.length === 1 && prod[0].slug.startsWith("prueba-panel"), `producto creado con slug automático (${prod[0] && prod[0].slug})`);
  await p.locator(".publicar", { hasText: "sin publicar" }).waitFor();
  ok(true, "barra: cambios sin publicar (publicación manual)");
  await shot("09-catalogo");
  await p.click('.publicar [data-accion="publicar"]');
  await p.locator(".publicar.publicando").waitFor();
  ok((await p.textContent(".publicar")).includes("Publicando"), "Publicar cambios: muestra Publicando… (1–2 min)");

  // Ocultar (recomendado) en lugar de borrar
  await p.goto(B + `/admin/#/catalogo/producto/${prod[0].id}`);
  await p.locator('[data-accion="quitar"]').click();
  await p.locator('.hoja [data-r="ocultar"]').click();
  await toastCon("oculto");
  ok((await servicio.from("productos").select("visible").eq("id", prod[0].id).single()).data.visible === false, "Ocultar producto");

  // ---------------------------------------------------------------- Promo con vista previa
  await p.goto(B + "/admin/#/promos/nueva");
  await p.locator("#form-promo").waitFor();
  await p.fill('[name="titulo"]', MARCA);
  await p.fill('[name="texto"]', "Texto de la promo");
  await p.fill('[name="boton_texto"]', "Pedir");
  await p.fill('[name="boton_url"]', "javascript:alert(1)");
  await p.click('#form-promo button[type="submit"]', { force: true }); // apagado (aria-disabled): marca el error
  ok(await p.locator('[name="boton_url"][aria-invalid="true"]').count() === 1, "rechaza enlaces que no son / ni https://");
  await p.fill('[name="boton_url"]', "/disenar");
  // Fin antes de inicio, y sin inicio con fin en el pasado: mensaje claro antes de llegar a la base de datos
  const local = (ms) => new Date(ms - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  await p.fill('[name="inicio"]', local(Date.now() + 3 * 864e5));
  await p.fill('[name="fin"]', local(Date.now() + 2 * 864e5));
  await p.click('#form-promo button[type="submit"]', { force: true });
  ok(/después de la de inicio/.test(await p.textContent("#form-promo")), "promo: fin antes del inicio se explica");
  await p.fill('[name="inicio"]', "");
  await p.fill('[name="fin"]', local(Date.now() - 864e5));
  await p.click('#form-promo button[type="submit"]', { force: true });
  ok(/empieza al guardar/.test(await p.textContent("#form-promo")) && !(await servicio.from("promociones").select("id").eq("titulo", MARCA)).data.length, "promo: sin inicio y con fin pasado no se guarda y se explica");
  await p.fill('[name="fin"]', "");
  ok((await p.textContent("#vista-promo")).includes(MARCA), "vista previa con el texto escrito");
  await shot("10-promo");
  await p.click('#form-promo button[type="submit"]');
  await toastCon("Promoción guardada");
  const pr = (await servicio.from("promociones").select("*").eq("titulo", MARCA)).data;
  creados.promociones.push(...pr.map((x) => x.id));
  ok(pr.length === 1 && pr[0].boton_url === "/disenar", "promoción guardada");

  // ---------------------------------------------------------------- Ajustes
  const ajOriginal = (await servicio.from("ajustes").select("*").eq("id", 1).single()).data;
  await p.goto(B + "/admin/#/ajustes");
  await p.locator("#form-ajustes").waitFor();
  await p.fill('[name="aviso_topbar"]', MARCA);
  await p.click('#form-ajustes button[type="submit"]');
  await toastCon("Ajustes guardados");
  const aj = (await servicio.from("ajustes").select("*").eq("id", 1).single()).data;
  ok(aj.aviso_topbar === MARCA && JSON.stringify(aj.horario) === JSON.stringify(ajOriginal.horario) && JSON.stringify(aj.precios_desde) === JSON.stringify(ajOriginal.precios_desde), "ajustes: guarda el aviso sin tocar lo demás");
  await shot("11-ajustes");
  // Precios "desde": una fila fija por tamaño; se guardan con la clave del tamaño
  await p.goto(B + "/admin/#/ajustes");
  await p.locator("#form-ajustes").waitFor();
  ok(await p.locator('#form-ajustes [name^="precio_"]').count() === 6, "precios “desde”: 6 tamaños fijos");
  await p.fill('[name="precio_mediano"]', "675");
  await p.fill('[name="precio_fiesta"]', "");
  await p.click('#form-ajustes button[type="submit"]');
  await toastCon("Ajustes guardados");
  const ajPrecios = (await servicio.from("ajustes").select("precios_desde").eq("id", 1).single()).data.precios_desde;
  ok(ajPrecios.mediano === 675 && !("fiesta" in ajPrecios) && Object.keys(ajPrecios).every((k) => ["mini", "chico", "mediano", "grande", "extra", "fiesta"].includes(k)), `precios guardados por clave (${JSON.stringify(ajPrecios)})`);
  ok(!(await p.locator('[name="zona_entrega"]').count()), "Ajustes ya no pide la zona de entrega (texto libre)");
  await servicio.from("ajustes").update({ aviso_topbar: ajOriginal.aviso_topbar, precios_desde: ajOriginal.precios_desde }).eq("id", 1);

  // ---------------------------------------------------------------- Respaldos y fotos sin usar
  const huerfana = `promos/prueba-panel-huerfana-${Date.now()}.webp`;
  await servicio.storage.from("fotos").upload(huerfana, await sharp({ create: { width: 8, height: 8, channels: 3, background: "#fde7eb" } }).webp().toBuffer(), { contentType: "image/webp" });
  creados.fotos.push(huerfana);
  const semanal = "semanal/respaldo-2000-01-01T00-00-00.json";
  await servicio.storage.from("respaldos").upload(semanal, JSON.stringify({ prueba: MARCA }), { contentType: "application/json", upsert: true });
  try {
    await p.goto(B + "/admin/#/respaldos");
    await p.locator(`[data-ruta="${semanal}"]`).waitFor();
    await shot("12-respaldos");
    const [d1] = await Promise.all([p.waitForEvent("download"), p.click('[data-accion="respaldo-ahora"]')]);
    const r1 = JSON.parse(fs.readFileSync(await d1.path(), "utf8"));
    ok(/^respaldo-corazon-de-coco-[0-9]{4}-[0-9]{2}-[0-9]{2}[.]json$/.test(d1.suggestedFilename()) && r1.tablas.productos.length > 0 && Array.isArray(r1.tablas.pedidos) && !("admins" in r1.tablas), `Descargar respaldo: archivo con todas las tablas (sin cuentas) [${d1.suggestedFilename()} | ${Object.keys(r1.tablas).join(",")}]`);
    const [d2] = await Promise.all([p.waitForEvent("download"), p.click(`[data-ruta="${semanal}"]`)]);
    ok(JSON.parse(fs.readFileSync(await d2.path(), "utf8")).prueba === MARCA, "descarga un respaldo automático (enlace firmado)");
    // Con el margen normal (48 h) la foto recién subida NO se ofrece para borrar
    await p.goto(B + "/admin/#/respaldos");
    await p.click('[data-accion="buscar-fotos"]');
    await p.locator("#huerfanas .aviso, #huerfanas [data-accion=borrar-fotos]").first().waitFor({ timeout: 30000 });
    ok(!(await p.locator(`#huerfanas img[src*="prueba-panel-huerfana"]`).count()), "las fotos recientes no se ofrecen para borrar");
    // Sin margen: aparece y se borra; las fotos en uso se quedan
    await p.goto(B + "/admin/#/respaldos?horas=0");
    await p.click('[data-accion="buscar-fotos"]');
    await p.locator('[data-accion="borrar-fotos"]').waitFor({ timeout: 30000 });
    await p.click('[data-accion="borrar-fotos"]');
    await p.locator('.hoja [data-r="si"]').click();
    await toastCon("borrada");
    const existe = async (ruta) => { const [c, ...n] = ruta.split("/"); return (await servicio.storage.from("fotos").list(c, { search: n.join("/") })).data.some((f) => f.name === n.join("/")); };
    ok(!(await existe(huerfana)), "borra la foto sin usar");
    const enUso = (await servicio.from("productos").select("foto").not("foto", "is", null).limit(3)).data.map((x) => x.foto);
    ok((await Promise.all(enUso.map(existe))).every(Boolean), "las fotos en uso siguen ahí");
  } finally {
    await servicio.storage.from("respaldos").remove([semanal]);
  }

  // ---------------------------------------------------------------- Más / salir
  await p.goto(B + "/admin/#/mas");
  await p.locator('[data-accion="salir"]').click();
  await p.locator('.hoja [data-r="si"]').click();
  await p.locator("#form-entrar").waitFor();
  ok(true, "cerrar sesión vuelve a Entrar");
} catch (e) {
  fallos++;
  console.log("  FALLA (excepción):", e.message.split("\n")[0]);
  await shot("error");
  console.log("  toasts:", JSON.stringify(await p.locator(".toast").allTextContents()), "| errores de campo:", JSON.stringify(await p.locator(".error-campo").allTextContents()));
} finally {
  // ---------------------------------------------------------------- Limpieza (solo dev)
  for (const t of ["pedidos", "rebanadas", "productos", "promociones"]) if (creados[t].length) await servicio.from(t).delete().in("id", creados[t]);
  for (const f of creados.fechas) await servicio.from("fechas_bloqueadas").delete().eq("fecha", f);
  if (creados.fotos.length) await servicio.storage.from("fotos").remove(creados.fotos.filter(Boolean));
  // borrar un producto deja una redirección (correcto); la de la prueba se quita
  await servicio.from("redirecciones").delete().like("origen", "%prueba-panel%");
  for (const [t, campo] of [["pedidos", "cliente"], ["rebanadas", "nombre"], ["productos", "nombre"], ["promociones", "titulo"]]) await servicio.from(t).delete().like(campo, "Prueba Panel %");
  for (const carpeta of ["rebanadas", "productos", "promos"]) {
    const { data } = await servicio.storage.from("fotos").list(carpeta, { search: "prueba-panel", limit: 100 });
    if (data && data.length) await servicio.storage.from("fotos").remove(data.map((f) => `${carpeta}/${f.name}`));
  }
  await servicio.from("redirecciones").delete().like("origen", "%prueba-panel%");
  for (const t of ["pedidos", "rebanadas", "productos", "promociones"]) {
    const campo = { pedidos: "cliente", rebanadas: "nombre", productos: "nombre", promociones: "titulo" }[t];
    const quedan = (await servicio.from(t).select("id").like(campo, "Prueba Panel %")).data.length;
    if (quedan) console.log(`  AVISO: quedan ${quedan} filas de prueba en ${t}`);
  }
  fs.rmSync(fotoJpg, { force: true });
}
ok(ordenInicial === await ordenDe(), "el orden de rebanadas y productos no cambió sin arrastrar");
ok(csp.length === 0, `sin violaciones de CSP${csp.length ? ": " + csp.join(" | ") : ""}`);
ok(errores.length === 0, `sin errores de JS${errores.length ? ": " + errores.join(" | ") : ""}`);
console.log(fallos ? `${fallos} FALLAS` : "TODO OK");
await br.close(); srv.close();
