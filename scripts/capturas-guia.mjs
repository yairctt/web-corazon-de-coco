// Genera las capturas de GUIA_PANEL.md (docs/guia/*.jpg) con datos de ejemplo en Supabase DEV y los borra al final.
//   npm run build && node scripts/capturas-guia.mjs
//
// Solo se ven los pedidos que crea este script: el navegador agrega `id=in.(<ejemplos>)` a toda consulta de pedidos,
// así nunca aparece (ni se modifica) un pedido que ya estaba en dev. Al final se comprueba que ningún otro pedido cambió.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import sharp from "sharp";
import { chromium } from "playwright-core";
import { createClient } from "@supabase/supabase-js";
import { proyecto } from "./lib/entorno.mjs";
import { servir } from "./serve.mjs";
import { CHROME, exigirDistDev } from "../tests/e2e/_comun.mjs";

const dev = proyecto("dev");
exigirDistDev("dist", new URL(dev.url).hostname.split(".")[0]);
const SALIDA = path.join("docs", "guia");
fs.mkdirSync(SALIDA, { recursive: true });
const servicio = createClient(dev.url, dev.secret, { auth: { persistSession: false } });
const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
const manana = new Date(Date.parse(hoy) + 864e5).toISOString().slice(0, 10);
const EJEMPLO = "[EJEMPLO GUÍA]";

const srv = await servir("dist", 5310);
const B = `http://127.0.0.1:${srv.puerto}`;
const br = await chromium.launch({ executablePath: CHROME });
const ctx = await br.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await ctx.route(/\/api\/publicar/, (r) => r.fulfill({ status: 202, body: "{}" }));
// En las capturas generales no aparece la invitación a activar avisos (tiene su propia captura)
await ctx.addInitScript(() => { try { localStorage.setItem("cdc-panel-sin-aviso-push", "1"); } catch (e) {} });
const p = await ctx.newPage();
const creados = [];

/** Captura la pantalla visible (o un elemento) y la guarda como JPEG de 390 px de ancho. */
async function capturar(nombre, { selector, alto } = {}) {
  await p.waitForTimeout(400);
  const buf = selector ? await p.locator(selector).first().screenshot() : await p.screenshot({ clip: alto ? { x: 0, y: 0, width: 390, height: alto } : undefined });
  await sharp(buf).resize({ width: 390 * 2 }).jpeg({ quality: 78, mozjpeg: true }).toFile(path.join(SALIDA, `${nombre}.jpg`));
  console.log(`  ${nombre}.jpg`);
}

/** Pedidos que no son de este script: id -> actualizado_en (para comprobar al final que nadie los tocó). */
async function otrosPedidos() {
  const { data, error } = await servicio.from("pedidos").select("id, actualizado_en");
  if (error) throw new Error(`no se pudieron leer los pedidos: ${error.message}`);
  return new Map(data.filter((x) => !creados.includes(x.id)).map((x) => [x.id, x.actualizado_en]));
}
const antes = await otrosPedidos();

try {
  // Datos de ejemplo (nombres inventados)
  const { data: peds } = await servicio.from("pedidos").insert([
    { cliente: "Ana Pérez", telefono: "2881000001", descripcion: "Pastel de fresas, 20 personas", fecha: hoy, hora: "17:00", entrega: "recoger", total: 650, anticipo: 300, estado: "confirmado", notas: EJEMPLO },
    { cliente: "Luis Gómez", telefono: "2881000002", descripcion: "Mesa de postres", fecha: manana, hora: "12:00", entrega: "domicilio", direccion: "Calle Ejemplo 10", total: 1800, anticipo: 1800, estado: "en_preparacion", notas: EJEMPLO },
  ]).select("id");
  creados.push(...peds.map((x) => x.id));
  // Dos pedidos "desde la web" para la bandeja de pedidos nuevos
  const primerDia = async (tipo, desde) => {
    for (let i = 0; i < 14; i++) {
      const fecha = new Date(Date.parse(desde) + i * 864e5).toISOString().slice(0, 10);
      const ev = (await servicio.rpc("evaluar_fecha", { p_tipo: tipo, p_fecha: fecha })).data;
      if (ev && ev.permitido) return { fecha, franja: ev.franjas[0] };
    }
    throw new Error("no hay días disponibles para el ejemplo");
  };
  const { data: rebs } = await servicio.from("rebanadas").select("clave").eq("publicada", true).neq("nivel", "agotado").order("orden").limit(2);
  const web = [
    { tipo: "rebanadas", nombre: "Sofía Martínez", correo: "sofia.martinez@example.com", ...(await primerDia("rebanadas", hoy)), items: rebs.map((r) => ({ clave: r.clave, cantidad: 1 })) },
    { tipo: "pastel", nombre: "Diego Ramírez", ...(await primerDia("pastel", hoy)), cotizacion: { resumen: "Pastel Grande (20 personas) · Pan: Vainilla · Relleno: Fresas con crema · Ocasión: Cumpleaños", tamano: "Grande" }, precio_referencia: 750 },
  ];
  for (const w of web) {
    const r = await servicio.rpc("crear_pedido_web", { p: { ...w, telefono: "2881000004", entrega: "recoger", aviso_privacidad: true, notas: EJEMPLO }, p_ip_hash: `guia-${Date.now()}-${w.tipo}`, p_telefono_hash: `guia-${w.tipo}` });
    if (r.error) throw new Error(`pedido de ejemplo: ${r.error.message}`);
    creados.push(r.data.id);
  }
  // Pastel basado en un diseño del catálogo con 2 fotos de referencia (bucket privado "referencias")
  const { data: disenoEj } = await servicio.from("productos").select("slug, categoria:categorias!inner(slug)").eq("visible", true).eq("categoria.slug", "pasteles").limit(1);
  const subida = crypto.randomUUID();
  const rutas = [`${subida}/1.jpg`, `${subida}/2.jpg`];
  const { error: eSub } = await servicio.rpc("registrar_subida_referencias", { p_subida: subida, p_rutas: rutas, p_ip_hash: `guia-${subida}` });
  if (eSub) throw new Error(`fotos de ejemplo: ${eSub.message}`);
  const fuentes = fs.readdirSync(path.join("images", "fuentes")).filter((f) => /pastel/i.test(f)).slice(0, 2);
  for (const [i, ruta] of rutas.entries()) {
    const buf = await sharp(path.join("images", "fuentes", fuentes[i % fuentes.length])).flatten({ background: "#ffffff" }).resize({ width: 1200, withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
    const { error } = await servicio.storage.from("referencias").upload(ruta, buf, { contentType: "image/jpeg" });
    if (error) throw new Error(`foto de ejemplo: ${error.message}`);
  }
  const conFotos = await servicio.rpc("crear_pedido_con_referencias", {
    p: { tipo: "pastel", nombre: "Valeria Torres", ...(await primerDia("pastel", hoy)), telefono: "2881000005", entrega: "recoger", aviso_privacidad: true, notas: EJEMPLO,
      cotizacion: { resumen: "Pastel Mediano (15 personas) · Pan: Red Velvet · Relleno: Queso crema con zarzamora · Cambios: en tonos lila y con el nombre Valeria", tamano: "Mediano", cambios: "En tonos lila y con el nombre Valeria" },
      diseno: disenoEj[0] ? `pasteles/${disenoEj[0].slug}` : undefined, referencias: { subida, rutas } },
    p_ip_hash: `guia-${Date.now()}-fotos`, p_telefono_hash: "guia-fotos",
  });
  if (conFotos.error) throw new Error(`pedido con fotos de ejemplo: ${conFotos.error.message}`);
  creados.push(conFotos.data.id);
  const { data: zona } = await servicio.from("zonas_entrega").insert({ nombre: "Centro (ejemplo)", costo: 30, activa: true, orden: -1 }).select("id").single();

  // El panel solo ve (y solo puede cambiar) los pedidos de ejemplo
  const soloEjemplos = (route) => {
    const u = new URL(route.request().url());
    u.searchParams.append("id", `in.(${creados.join(",")})`);
    return route.continue({ url: u.toString() });
  };
  const origenSb = new URL(dev.url).origin;
  await ctx.route((u) => u.origin === origenSb && u.pathname === "/rest/v1/pedidos", soloEjemplos);

  // Entrar
  await p.goto(`${B}/admin/`);
  await p.locator("#form-entrar").waitFor();
  await capturar("01-entrar");
  await p.fill('input[name="correo"]', dev.env.TEST_ADMIN_EMAIL);
  await p.fill('input[name="contrasena"]', dev.env.TEST_ADMIN_PASSWORD);
  await p.click('#form-entrar button[type="submit"]');
  await p.locator("#rebanadas-hoy .lista").waitFor({ timeout: 20000 });
  await capturar("02-hoy");
  await capturar("18-pedidos-nuevos", { selector: "#nuevos" });
  // Pedido con diseño del catálogo y fotos del cliente, y el visor con "Descargar"
  const conFotosTarjeta = p.locator("#lista-nuevos .pedido", { hasText: "Valeria Torres" });
  await conFotosTarjeta.locator(".foto-cliente img[src]").nth(1).waitFor({ timeout: 15000 });
  await conFotosTarjeta.scrollIntoViewIfNeeded();
  await p.waitForTimeout(800);
  await capturar("24-fotos-cliente", { selector: '#lista-nuevos .pedido:has-text("Valeria Torres")' });
  await conFotosTarjeta.locator(".foto-cliente").first().click();
  await p.locator('.hoja-visor [data-visor="img"][src]').waitFor({ timeout: 10000 });
  await p.waitForTimeout(600);
  await capturar("25-visor-foto");
  await p.click('.hoja-visor [data-visor="cerrar"]');
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.locator('#lista-nuevos [data-flujo="confirmado"]').first().click();
  await p.locator(".hoja textarea[name=mensaje]").waitFor();
  await capturar("19-aceptar-pedido");
  // Casilla "Avisar por correo" (el pedido de ejemplo tiene correo)
  await p.locator('.hoja input[name="avisar_correo"]').scrollIntoViewIfNeeded();
  await capturar("26-avisar-correo", { selector: ".hoja" });
  await p.click('.hoja [data-r="no"]');
  await capturar("20-inventario", { selector: "#rebanadas-hoy .lista li:first-child" });
  await p.locator("#t-entregas").scrollIntoViewIfNeeded();
  await p.evaluate(() => window.scrollBy(0, -70));
  await capturar("03-entregas");

  // Pedido nuevo
  await p.goto(`${B}/admin/#/pedidos/nuevo`);
  await p.locator("#form-pedido").waitFor();
  await p.fill('[name="cliente"]', "Carmen Ruiz");
  await p.fill('[name="telefono"]', "2881000003");
  await p.fill('[name="descripcion"]', "Pastel de chocolate con dedicatoria");
  await p.fill('[name="fecha"]', manana);
  await capturar("04-pedido-nuevo");
  await p.goto(`${B}/admin/#/pedidos`);
  await p.locator(".total-mes").waitFor();
  await capturar("05-pedidos");
  await p.goto(`${B}/admin/#/pedidos/calendario?dia=${manana}&mes=${manana.slice(0, 7)}`);
  await p.locator(".mes").waitFor();
  await capturar("06-calendario");

  // Rebanadas y cambiar orden
  await p.goto(`${B}/admin/#/rebanadas`);
  await p.locator("#orden-rebanadas").waitFor();
  await capturar("07-rebanadas");
  await p.click('[data-orden="iniciar"]');
  await capturar("08-cambiar-orden");
  await p.click('[data-orden="cancelar"]');
  await p.locator("#orden-rebanadas a.cuerpo").first().click();
  await p.locator("#form-rebanada").waitFor();
  await capturar("09-editar-rebanada");

  // Recorte de foto
  const foto = path.join(os.tmpdir(), "guia-foto.jpg");
  await sharp(path.join("images", "fuentes", fs.readdirSync(path.join("images", "fuentes")).find((f) => /pastel|fresa/i.test(f)) || fs.readdirSync(path.join("images", "fuentes"))[0])).jpeg().toFile(foto);
  const [elegir] = await Promise.all([p.waitForEvent("filechooser"), p.click('[data-accion="elegir-foto"]')]);
  await elegir.setFiles(foto);
  await p.locator(".recorte").waitFor();
  await capturar("10-recorte");
  await p.click('.recorte [data-r="cancelar"]');
  fs.rmSync(foto, { force: true });

  // Catálogo con barra de publicación
  await p.evaluate(() => localStorage.setItem("cdc-panel-publicar", JSON.stringify({ pendienteDesde: Date.now() })));
  await p.goto(`${B}/admin/#/catalogo`);
  await p.locator("#lista-productos .lista").waitFor();
  await capturar("11-catalogo");
  await p.evaluate(() => localStorage.removeItem("cdc-panel-publicar"));
  await p.locator("#lista-productos a.cuerpo").first().click();
  await p.locator("#form-producto").waitFor();
  await p.click('[data-accion="quitar"]');
  await p.locator(".hoja").waitFor();
  await capturar("12-ocultar-o-borrar");
  await p.click('.hoja [data-r="no"]');

  // Promoción con vista previa
  await p.goto(`${B}/admin/#/promos/nueva`);
  await p.locator("#form-promo").waitFor();
  await p.fill('[name="titulo"]', "2x1 en rebanadas los martes");
  await p.fill('[name="texto"]', "Solo en tienda, hasta agotar existencias.");
  await p.fill('[name="boton_texto"]', "Ver rebanadas");
  await p.fill('[name="boton_url"]', "/#antojos");
  await p.locator(".vista-previa").scrollIntoViewIfNeeded();
  await capturar("13-promo-vista-previa");
  await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("cdc-borrador:")) localStorage.removeItem(k); });

  // Ajustes, cerrar temporalmente, respaldos
  await p.goto(`${B}/admin/#/ajustes`);
  await p.locator("#form-ajustes").waitFor();
  await capturar("14-ajustes");
  await p.goto(`${B}/admin/#/hoy`);
  await p.locator("#rebanadas-hoy .lista").waitFor();
  await p.click('.acceso[data-accion="cerrar"]');
  await p.locator(".hoja").waitFor();
  await capturar("15-cerrar-temporalmente");
  await p.keyboard.press("Escape");
  await p.goto(`${B}/admin/#/respaldos`);
  await p.locator("#semanales .lista, #semanales .vacio").first().waitFor();
  await capturar("16-respaldos");
  await p.goto(`${B}/admin/#/zonas`);
  await p.locator("#lista-zonas .lista").waitFor();
  await capturar("21-zonas");
  await p.goto(`${B}/admin/#/mensajes`);
  await p.locator("#form-mensajes").waitFor();
  await capturar("22-mensajes");
  await p.goto(`${B}/admin/#/mas`);
  await p.locator('[data-accion="salir"]').waitFor();
  // En la guía no aparece ningún correo real
  await p.evaluate(() => { const s = document.querySelector(".seccion .nota strong"); if (s) s.textContent = "tucorreo@ejemplo.com"; });
  await capturar("17-mas");
  // Avisos en iPhone (Safari, sin instalar): pasos para agregar el panel a inicio
  const ctxI = await br.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1" });
  const pi = await ctxI.newPage();
  await pi.goto(`${B}/admin/`);
  await pi.fill('input[name="correo"]', dev.env.TEST_ADMIN_EMAIL);
  await pi.fill('input[name="contrasena"]', dev.env.TEST_ADMIN_PASSWORD);
  await pi.click('#form-entrar button[type="submit"]');
  await pi.locator("#rebanadas-hoy").waitFor({ timeout: 20000 });
  await pi.goto(`${B}/admin/#/avisos`);
  await pi.locator(".pasos-instalar").waitFor();
  await pi.waitForTimeout(400);
  const bufI = await pi.screenshot();
  await sharp(bufI).resize({ width: 390 * 2 }).jpeg({ quality: 78, mozjpeg: true }).toFile(path.join(SALIDA, "23-avisos-iphone.jpg"));
  console.log("  23-avisos-iphone.jpg");
  await ctxI.close(); // (esta captura no muestra pedidos)
  await servicio.from("zonas_entrega").delete().eq("id", zona.id);
} finally {
  await servicio.from("zonas_entrega").delete().eq("nombre", "Centro (ejemplo)");
  await servicio.from("intentos_pedido").delete().like("ip_hash", "guia-%");
  const { data: fotosEj } = await servicio.from("fotos_referencia").select("ruta").like("ip_hash", "guia-%");
  if (fotosEj && fotosEj.length) {
    await servicio.storage.from("referencias").remove(fotosEj.map((f) => f.ruta));
    await servicio.from("fotos_referencia").delete().in("ruta", fotosEj.map((f) => f.ruta));
  }
  if (creados.length) await servicio.from("pedidos").delete().in("id", creados);
  await servicio.from("pedidos").delete().eq("notas", EJEMPLO);
  await br.close();
  srv.close();
}
// Ningún pedido que ya existía se modificó ni se borró
const despues = await otrosPedidos();
const tocados = [...antes].filter(([id, t]) => despues.get(id) !== t);
if (tocados.length) { console.error(`ATENCIÓN: cambiaron ${tocados.length} pedido(s) que no son de ejemplo.`); process.exit(1); }
console.log(`Capturas en ${SALIDA}/ (solo con pedidos de ejemplo; ${antes.size} pedido(s) existente(s) sin tocar)`);
