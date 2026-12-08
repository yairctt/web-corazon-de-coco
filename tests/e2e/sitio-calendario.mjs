// Pruebas del calendario del cotizador (390 px). Uso: node calendario.mjs <dist> [capturas]
import fs from "node:fs";
import { chromium } from "playwright-core";
import { startServer, CHROME } from "./_comun.mjs";
import { esperar } from "./_esperar.mjs";
const [root, out] = process.argv.slice(2);
if (out) fs.mkdirSync(out, { recursive: true });
const srv = await startServer(root, 5260);
const B = "http://127.0.0.1:5260";
const br = await chromium.launch({ executablePath: CHROME });
let fallos = 0;
const ok = (c, m) => { console.log(`${c ? "  OK  " : "  FALLA"} ${m}`); if (!c) fallos++; };
const hoyMx = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
const mas = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const HOY = hoyMx();

async function abrir({ fechas, ajustes } = {}) {
  const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.route(/google-analytics|googletagmanager|_vercel/, (r) => r.abort());
  if (fechas) await ctx.route(/\/rest\/v1\/rpc\/fechas_no_disponibles/, (r) => r.fulfill({ json: fechas }));
  // Por defecto el negocio está abierto, sin importar cómo esté dev en ese momento (cada caso puede cambiarlo)
  ajustes = { cerrado: false, cerrado_hasta: null, dias_anticipacion: 3, ...(ajustes || {}) };
  if (ajustes) await ctx.route(/\/rest\/v1\/ajustes\?/, async (r) => {
    // Si el contexto ya se cerró (fin de un caso), se ignora la petición pendiente
    try { const res = await r.fetch(); const d = await res.json(); await r.fulfill({ response: res, json: d.map((a) => ({ ...a, ...ajustes })) }); } catch { /* contexto cerrado */ }
  });
  const p = await ctx.newPage();
  const errores = [];
  p.on("pageerror", (e) => errores.push(e.message));
  await p.goto(B + "/disenar", { waitUntil: "domcontentloaded" });
  await esperar(p, () => document.documentElement.dataset.cdcCalendario === "ok");
  await p.evaluate(() => window.addEventListener("click", (e) => { if (e.target.closest("a[href*='wa.me']")) e.preventDefault(); }, true));
  return { p, ctx, errores };
}
const elegido = (p) => p.evaluate(() => document.querySelector(".cdc-cal-dia.elegido")?.dataset.fecha || null);

// 1. Básico: anticipación de 3 días y primera fecha disponible preseleccionada
{
  const { p, ctx, errores } = await abrir({ fechas: [] });
  ok(await p.isVisible("#calendarioPedido") && (await p.getAttribute("#builderFecha", "type")) === "hidden", "el calendario reemplaza al selector del navegador");
  const minima = mas(HOY, 3);
  ok((await elegido(p)) === minima, `preselecciona la primera fecha disponible (${minima})`);
  const antes = mas(HOY, 2);
  if (antes.slice(0, 7) === HOY.slice(0, 7) || true) {
    const dis = await p.evaluate((d) => document.querySelector(`[data-fecha="${d}"]`)?.getAttribute("aria-disabled"), antes);
    ok(dis === "true" || dis === undefined, `un día dentro de la anticipación no se puede elegir (${antes})`);
  }
  ok((await p.textContent("#resumenFecha")).trim().length > 5 && (await p.textContent("#resumenFecha")) !== "Por definir", `el resumen muestra la fecha: ${await p.textContent("#resumenFecha")}`);
  const ths = await p.$$eval(".cdc-cal-tabla th span[aria-hidden]", (t) => t.map((x) => x.textContent).join(""));
  ok(ths === "LMMJVSD", `la semana empieza en lunes (${ths})`);
  const tamanos = await p.$$eval(".cdc-cal-dia, .cdc-cal-nav", (b) => b.map((x) => Math.round(Math.min(x.getBoundingClientRect().width, x.getBoundingClientRect().height))));
  ok(Math.min(...tamanos) >= 44, `botones cómodos con el dedo (mínimo ${Math.min(...tamanos)} px)`);
  const alto = await p.$eval(".cdc-cal-dia", (x) => x.getBoundingClientRect().height);
  ok(alto >= 44, `altura de cada día ≥ 44 px (${alto})`);
  if (out) { await p.locator("#pasoFecha").scrollIntoViewIfNeeded(); await p.locator("#pasoFecha").screenshot({ path: `${out}/calendario-390.png` }); }
  ok(errores.length === 0, `sin errores de JS ${errores.join(" | ")}`);
  await ctx.close();
}

// 2. Fecha bloqueada / día lleno: no se puede elegir y la selección pasa a la siguiente libre
{
  const minima = mas(HOY, 3);
  const { p, ctx } = await abrir({ fechas: [minima, mas(HOY, 4)] });
  ok((await elegido(p)) === mas(HOY, 5), `con ${minima} y el siguiente bloqueados, se elige ${mas(HOY, 5)}`);
  // ir al mes de la fecha bloqueada si es necesario y tocarla
  const visible = await p.$(`[data-fecha="${minima}"]`);
  if (visible) {
    await p.click(`[data-fecha="${minima}"]`, { force: true });
    ok((await p.textContent(".cdc-cal-ayuda")).includes("no tenemos disponibilidad"), "tocar un día no disponible explica el motivo");
    ok((await elegido(p)) === mas(HOY, 5), "la fecha elegida no cambia");
    ok((await p.getAttribute(`[data-fecha="${minima}"]`, "aria-label")).includes("no disponible"), "el lector de pantalla escucha 'no disponible'");
  }
  await ctx.close();
}

// 3. Teclado: flechas, Enter, AvPág
{
  const { p, ctx } = await abrir({ fechas: [] });
  const inicial = await elegido(p);
  await p.focus(`[data-fecha="${inicial}"]`);
  await p.keyboard.press("ArrowRight");
  ok(await p.evaluate(() => document.activeElement.dataset.fecha), "las flechas mueven el foco");
  // No depende de la fecha de hoy: el día siguiente puede estar cerrado (p. ej. sábado en el horario de dev).
  // Enter sobre un día no disponible no cambia la elección; se avanza con las flechas hasta uno disponible.
  const foco = () => p.evaluate(() => ({ fecha: document.activeElement.dataset.fecha, apagado: document.activeElement.getAttribute("aria-disabled") === "true" }));
  let f = await foco();
  if (f.apagado) {
    await p.keyboard.press("Enter");
    ok((await elegido(p)) === inicial, `Enter sobre un día no disponible no lo elige (${f.fecha})`);
  }
  for (let i = 0; i < 14 && f.apagado; i++) { await p.keyboard.press("ArrowRight"); f = await foco(); }
  ok(!f.apagado, `las flechas llegan a un día disponible (${f.fecha})`);
  const enfocada = f.fecha;
  await p.keyboard.press("Enter");
  ok((await elegido(p)) === enfocada, `Enter elige el día enfocado (${enfocada})`);
  const mesAntes = await p.textContent(".cdc-cal-mes");
  await p.keyboard.press("PageDown");
  ok((await p.textContent(".cdc-cal-mes")) !== mesAntes, `AvPág pasa al mes siguiente (${await p.textContent(".cdc-cal-mes")})`);
  await ctx.close();
}

// 4. Cerrado temporalmente + anticipación configurable
{
  const regreso = mas(HOY, 20);
  const { p, ctx } = await abrir({ fechas: [], ajustes: { cerrado: true, cerrado_mensaje: "Estamos de vacaciones.", cerrado_hasta: regreso, dias_anticipacion: 5 } });
  ok(await p.isVisible("#avisoCerrado"), `aviso de cerrado visible: "${(await p.textContent("#avisoCerrado")).trim()}"`);
  ok((await elegido(p)) === regreso, `solo se puede elegir desde el regreso (${regreso})`);
  ok((await p.textContent('[data-cdc="titulo-fecha"]')).includes("mínimo 5 días"), "el título usa la anticipación configurada (5 días)");
  await ctx.close();
}

// 5. Validación antes de abrir WhatsApp: sin fecha disponible no se envía
{
  const todas = Array.from({ length: 182 }, (_, i) => mas(HOY, i));
  const { p, ctx } = await abrir({ fechas: todas });
  ok((await elegido(p)) === null, "si no hay fechas libres no se preselecciona ninguna");
  const paginas = [];
  ctx.on("page", (x) => paginas.push(x));
  await p.locator("#btnCotizarPastelWa").scrollIntoViewIfNeeded();
  await p.click("#btnCotizarPastelWa");
  await p.waitForTimeout(500);
  ok(await p.isVisible("#calendarioMensaje"), `mensaje de error: "${(await p.textContent("#calendarioMensaje")).trim()}"`);
  ok(paginas.length === 0, "no se abre WhatsApp");
  const ev = await p.evaluate(() => dataLayer.filter((a) => a[0] === "event" && a[1] === "click_whatsapp").length);
  ok(ev === 0, "no se cuenta como clic a WhatsApp en GA");
  await ctx.close();
}

// 6. Con fecha válida, el mensaje de WhatsApp la incluye
{
  const { p, ctx } = await abrir({ fechas: [] });
  const iso = await elegido(p);
  const href = decodeURIComponent(await p.getAttribute("#btnCotizarPastelWa", "href"));
  const [y, m, d] = iso.split("-").map(Number);
  ok(href.includes(`${d} de`) && href.includes(String(y)), `el mensaje lleva la fecha elegida (${href.match(/Fecha del evento: ([^\n]+)/)?.[1]})`);
  await p.click("#btnCotizarPastelWa");
  const ev = await p.evaluate(() => dataLayer.filter((a) => a[0] === "event" && a[1] === "click_whatsapp").map((a) => a[2].origen));
  ok(ev.includes("cotizador"), "con fecha válida sí se registra el clic (origen cotizador)");
  await ctx.close();
}

console.log(fallos ? `${fallos} FALLAS` : "TODO OK");
await br.close(); srv.close();
