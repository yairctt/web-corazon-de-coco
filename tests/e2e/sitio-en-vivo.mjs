// Pruebas del contenido en vivo (intercepta las respuestas de Supabase para simular cambios). Uso: node en-vivo.mjs <dist> [capturas]
import fs from "node:fs";
import { chromium } from "playwright-core";
import { startServer, CHROME } from "./_comun.mjs";
import { esperar } from "./_esperar.mjs";
const [root, out] = process.argv.slice(2);
if (out) fs.mkdirSync(out, { recursive: true });
const srv = await startServer(root, 5250);
const B = "http://127.0.0.1:5250";
const br = await chromium.launch({ executablePath: CHROME });
let fallos = 0;
const ok = (c, m) => { console.log(`${c ? "  OK  " : "  FALLA"} ${m}`); if (!c) fallos++; };

async function pagina(ruta, modificar = {}) {
  const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.route(/google-analytics|googletagmanager|_vercel/, (r) => r.abort());
  for (const [tabla, fn] of Object.entries(modificar)) {
    await ctx.route(new RegExp(`/rest/v1/${tabla}(\\?|$)`), async (route) => {
      if (fn === "caido") return route.abort();
      const res = await route.fetch();
      const datos = await res.json();
      await route.fulfill({ response: res, json: fn(datos) });
    });
  }
  const p = await ctx.newPage();
  const errores = [];
  p.on("pageerror", (e) => errores.push(e.message));
  await p.goto(B + ruta, { waitUntil: "domcontentloaded" });
  await esperar(p, () => document.documentElement.dataset.cdcEnVivo);
  return { p, ctx, errores };
}

// 1. Datos iguales a los publicados: no se vuelve a dibujar
{
  const ctx = await br.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/google-analytics|googletagmanager|_vercel/, (r) => r.abort());
  const p = await ctx.newPage();
  await p.goto(B + "/", { waitUntil: "domcontentloaded" });
  await p.evaluate(() => { window.__primera = document.querySelector("#gridAntojos .rebanada-card"); });
  await esperar(p, () => document.documentElement.dataset.cdcEnVivo);
  ok(await p.evaluate(() => window.__primera === document.querySelector("#gridAntojos .rebanada-card")), "sin cambios en Supabase: las tarjetas no se vuelven a dibujar");
  ok(await p.evaluate(() => !!window.cdcAjustes), "los ajustes se leyeron de Supabase");
  await ctx.close();
}

// 1b. WhatsApp cambiado en Ajustes (10 dígitos): todos los enlaces wa.me usan 521 + número sin publicar
{
  const { p, ctx, errores } = await pagina("/contacto", { ajustes: (d) => d.map((a) => ({ ...a, whatsapp: "2889998877" })) });
  const hrefs = await p.$$eval('a[href^="https://wa.me/"]', (as) => as.map((a) => a.href));
  ok(hrefs.length > 2 && hrefs.every((h) => h.startsWith("https://wa.me/5212889998877?")), `enlaces wa.me con el número nuevo (${hrefs.length})`);
  ok(await p.evaluate(() => window.WHATSAPP_NUMERO === "5212889998877"), "window.WHATSAPP_NUMERO actualizado");
  const tels = await p.$$eval('a[href^="tel:"]', (as) => as.map((a) => a.getAttribute("href")));
  const textos = await p.$$eval('[data-cdc="telefono-texto"]', (ss) => ss.map((s) => s.textContent.trim()));
  ok(tels.length >= 2 && tels.every((h) => h === "tel:+522889998877"), `teléfono (top bar y pie) con el número nuevo (${tels.join(", ")})`);
  ok(textos.length >= 3 && textos.every((t) => t === "+52 288 999 8877"), `texto del teléfono actualizado (${textos.length})`);
  ok(errores.length === 0, `sin errores de JS ${errores.join(" | ")}`);
  await ctx.close();
}

// 2. Una rebanada agotada (0 piezas, sigue en el menú) y otra con precio nuevo
{
  const { p, ctx, errores } = await pagina("/", { rebanadas: (d) => d.map((r) => r.clave === "red-velvet" ? { ...r, nivel: "agotado" } : r.clave === "brownie-chispas" ? { ...r, precio: 42 } : r) });
  ok(await p.evaluate(() => document.querySelector('[data-antojo-id="red-velvet"]').classList.contains("rebanada-agotada")), "rebanada marcada como agotada en vivo");
  ok((await p.textContent('[data-antojo-id="brownie-chispas"] .rebanada-price')).includes("$42"), "precio actualizado en vivo");
  ok(await p.evaluate(() => document.querySelectorAll("#gridAntojos picture").length === 10), "se reutilizan las fotos optimizadas (<picture>)");
  ok(!(await p.evaluate(() => document.querySelector('[data-cdc="sin-rebanadas"]').innerHTML.trim())), "no aparece la franja (todavía hay rebanadas)");
  // la bandeja usa los datos nuevos
  await p.click('[data-antojo-id="brownie-chispas"] [data-accion="agregar-tarjeta"]');
  ok((await p.evaluate(() => JSON.parse(localStorage.getItem("corazon_bandeja_antojos"))["brownie-chispas"].precio)) === 42, "la bandeja toma el precio nuevo");
  ok(errores.length === 0, `sin errores de JS ${errores.join(" | ")}`);
  if (out) await p.screenshot({ path: `${out}/una-agotada.png`, fullPage: false, clip: { x: 0, y: 300, width: 390, height: 700 } });
  await ctx.close();
}

// 2b. Fuera del menú: la rebanada desaparece del sitio (aunque esté en el HTML publicado)
{
  const { p, ctx, errores } = await pagina("/", { rebanadas: (d) => d.map((r) => r.clave === "red-velvet" ? { ...r, disponible: false } : r) });
  ok(!(await p.locator('[data-antojo-id="red-velvet"]').count()), "fuera del menú: no aparece en el sitio");
  ok((await p.locator("#gridAntojos .rebanada-card").count()) > 0 && !(await p.evaluate(() => document.querySelector('[data-cdc="sin-rebanadas"]').innerHTML.trim())), "las demás siguen y no sale la franja");
  ok(errores.length === 0, `sin errores de JS ${errores.join(" | ")}`);
  await ctx.close();
}

// 2c. "Ocultar rebanadas agotadas": la de 0 piezas tampoco aparece
{
  const { p, ctx } = await pagina("/", {
    ajustes: (d) => d.map((a) => ({ ...a, ocultar_rebanadas_agotadas: true })),
    rebanadas: (d) => d.map((r) => r.clave === "red-velvet" ? { ...r, nivel: "agotado" } : r),
  });
  ok(!(await p.locator('[data-antojo-id="red-velvet"]').count()), "con “Ocultar rebanadas agotadas”, la agotada no aparece");
  await ctx.close();
}

// 3. Sin rebanadas disponibles: la sección se vuelve una franja compacta (mismo #antojos)
async function revisarFranja(p, titulo, nombre) {
  ok(await p.isVisible("#antojos .franja-sin-rebanadas"), `${nombre}: aparece la franja dentro de #antojos`);
  ok(!(await p.isVisible("#gridAntojos")) && !(await p.isVisible(".antojos-title")), `${nombre}: no se ve el título ni la grilla`);
  ok((await p.textContent(".franja-sin-rebanadas-titulo")).trim() === titulo, `${nombre}: título “${titulo}”`);
  ok((await p.textContent(".franja-sin-rebanadas-texto")).includes("Aparta las de mañana por WhatsApp"), `${nombre}: texto de apartar por WhatsApp`);
  ok((await p.getAttribute('.franja-sin-rebanadas a[data-wa-origen="sin-rebanadas"]', "href")).includes("wa.me"), `${nombre}: enlace de WhatsApp con origen 'sin-rebanadas'`);
  const botones = await p.$$eval(".franja-sin-rebanadas-acciones a", (as) => as.map((a) => [a.textContent.trim(), a.getAttribute("href"), Math.round(a.getBoundingClientRect().height)]));
  ok(JSON.stringify(botones.map((b) => b.slice(0, 2))) === JSON.stringify([["Ver catálogo", "/catalogo"], ["Pide tu pastel", "/disenar"]]) && botones.every((b) => b[2] >= 44),
    `${nombre}: botones Ver catálogo y Pide tu pastel (≥ 44 px) ${JSON.stringify(botones)}`);
  const alto = await p.evaluate(() => document.getElementById("antojos").getBoundingClientRect().height);
  ok(alto < 300, `${nombre}: franja compacta (${Math.round(alto)} px de alto)`);
}
{
  const { p, ctx, errores } = await pagina("/", { rebanadas: (d) => d.map((r) => ({ ...r, disponible: false })) });
  await revisarFranja(p, "Hoy no hay rebanadas", "ninguna en el menú");
  ok(errores.length === 0, `sin errores de JS ${errores.join(" | ")}`);
  if (out) await p.screenshot({ path: `${out}/sin-rebanadas-390.png`, fullPage: false, clip: { x: 0, y: 0, width: 390, height: 844 } });
  await ctx.close();
}
{
  // Todas agotadas (se muestran como "Agotado"): se acabaron; luego vuelve a haber una y regresa la sección
  let agotadas = true;
  const { p, ctx, errores } = await pagina("/", { rebanadas: (d) => (agotadas ? d.map((r) => ({ ...r, nivel: "agotado" })) : d) });
  await revisarFranja(p, "Hoy ya se acabaron las rebanadas", "todas agotadas");
  agotadas = false;
  await p.evaluate(() => window.cdcRevisarRebanadas());
  ok(await p.isVisible("#gridAntojos .rebanada-card") && await p.isVisible(".antojos-title"), "vuelve a haber: regresa la sección con sus tarjetas");
  ok(!(await p.locator(".franja-sin-rebanadas").count()) && !(await p.evaluate(() => document.getElementById("antojos").classList.contains("seccion-antojos--vacia"))), "vuelve a haber: se quita la franja");
  agotadas = true;
  await p.evaluate(() => window.cdcRevisarRebanadas());
  ok(await p.isVisible(".franja-sin-rebanadas"), "se agota la última con la página abierta: cambia a la franja");
  ok(errores.length === 0, `sin errores de JS ${errores.join(" | ")}`);
  await ctx.close();
}
{
  // “Ocultar rebanadas agotadas” y todas agotadas: el público no las ve, pero rebanadas_agotadas_hoy() dice que sí había
  const { p, ctx } = await pagina("/", {
    ajustes: (d) => d.map((a) => ({ ...a, ocultar_rebanadas_agotadas: true })),
    rebanadas: () => [],
    "rpc/rebanadas_agotadas_hoy": () => true,
  });
  await revisarFranja(p, "Hoy ya se acabaron las rebanadas", "agotadas ocultas");
  await ctx.close();
}
// Escritorio (1440 px): la franja en una sola fila
{
  const ctx = await br.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.route(/google-analytics|googletagmanager|_vercel/, (r) => r.abort());
  await ctx.route(/\/rest\/v1\/rebanadas\?/, async (route) => { const res = await route.fetch(); await route.fulfill({ response: res, json: (await res.json()).map((r) => ({ ...r, nivel: "agotado" })) }); });
  const p = await ctx.newPage();
  await p.goto(B + "/", { waitUntil: "domcontentloaded" });
  await esperar(p, () => document.documentElement.dataset.cdcEnVivo);
  const cajas = await p.$$eval(".franja-sin-rebanadas > *", (els) => els.map((e) => Math.round(e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2)));
  ok(cajas.length === 3 && Math.max(...cajas) - Math.min(...cajas) < 12, `1440 px: ícono, texto y botones en una fila (${cajas.join(", ")})`);
  const alto = await p.evaluate(() => document.getElementById("antojos").getBoundingClientRect().height);
  ok(alto < 200, `1440 px: franja compacta (${Math.round(alto)} px)`);
  if (out) { await p.locator("#antojos").scrollIntoViewIfNeeded(); await p.screenshot({ path: `${out}/sin-rebanadas-1440.png` }); }
  await ctx.close();
}

// 4. Promos: una vigente aparece; una vencida no
{
  const ahora = Date.now();
  const promos = [
    { id: "p1", titulo: "2x1 en rebanadas los martes", texto: "Solo en tienda, hasta agotar existencias.", foto: null, boton_texto: "Ver rebanadas", boton_url: "/#antojos", inicio: new Date(ahora - 864e5).toISOString(), fin: new Date(ahora + 864e5).toISOString(), orden: 0 },
    { id: "p2", titulo: "Vencida", texto: "", foto: null, boton_texto: null, boton_url: null, inicio: new Date(ahora - 3 * 864e5).toISOString(), fin: new Date(ahora - 864e5).toISOString(), orden: 1 },
  ];
  const { p, ctx } = await pagina("/", { promociones: () => promos });
  ok(await p.isVisible("#promociones"), "la sección de promociones aparece con una promo vigente");
  const titulos = await p.$$eval(".promo-card:not([hidden]) .promo-titulo", (h) => h.map((x) => x.textContent));
  ok(titulos.length === 1 && titulos[0].includes("2x1"), `solo la vigente: ${titulos.join(", ")}`);
  if (out) { await p.locator("#promociones").scrollIntoViewIfNeeded(); await p.screenshot({ path: `${out}/promo.png` }); }
  await ctx.close();
}

// 5. Cerrado temporalmente + horario nuevo
{
  const { p, ctx } = await pagina("/contacto", { ajustes: (d) => d.map((a) => ({ ...a, cerrado: true, cerrado_mensaje: "Estamos de vacaciones", cerrado_hasta: "2027-01-05", horario: { ...a.horario, sabado: { abre: "09:00", cierra: "14:00" } } })) });
  ok((await p.textContent('[data-cdc="aviso-topbar"]')) === "Estamos de vacaciones · Regresamos el 5 de enero", "la barra superior muestra el aviso de cerrado");
  ok((await p.innerHTML('[data-cdc="horario"]')).includes("Sáb: 9:00 AM - 2:00 PM"), "el horario de contacto se actualiza");
  await ctx.close();
}

// 6. Supabase caído: queda lo publicado, sin errores
{
  const { p, ctx, errores } = await pagina("/", { rebanadas: "caido", ajustes: "caido", promociones: "caido" });
  ok((await p.$$("#gridAntojos .rebanada-card")).length === 10, "sin conexión: siguen las 10 rebanadas publicadas");
  ok((await p.textContent('[data-cdc="aviso-topbar"]')).trim().length > 0, "sin conexión: sigue el aviso publicado");
  ok(errores.length === 0, `sin errores de JS ${errores.join(" | ")}`);
  await ctx.close();
}

console.log(fallos ? `${fallos} FALLAS` : "TODO OK");
await br.close(); srv.close();
