// Verifica con clics reales las acciones data-accion. Uso: node acciones.mjs <dist>
import { chromium } from "playwright-core";
import { startServer, CHROME } from "./_comun.mjs";
const srv = await startServer(process.argv[2], 5240);
const B = "http://127.0.0.1:5240";
const br = await chromium.launch({ executablePath: CHROME });
const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await ctx.route(/google-analytics|googletagmanager|_vercel/, (r) => r.abort());
const p = await ctx.newPage();
const errores = [];
p.on("pageerror", (e) => errores.push(e.message));
let fallos = 0;
const ok = (c, m) => { console.log(`${c ? "  OK  " : "  FALLA"} ${m}`); if (!c) fallos++; };
const hay = (sel) => p.evaluate((s) => !!document.querySelector(s), sel);

await p.goto(B + "/", { waitUntil: "networkidle" });
await p.click('[data-accion="cerrar-topbar"]');
ok(await hay(".top-bar.top-bar-hidden"), "cerrar barra superior");
await p.click('.header-actions-group [data-accion="abrir-drawer"]');
ok(await hay("#appDrawerOverlay.open"), "abrir menú lateral");
await p.click('#appDrawerOverlay .cajita-close-btn');
ok(!(await hay("#appDrawerOverlay.open")), "cerrar menú lateral");
await p.click('[data-accion="abrir-drawer"].app-chip');
ok(await hay("#appDrawerOverlay.open"), "chip 'Info & pedidos' abre el menú");
await p.click('#appDrawerOverlay [data-accion="cerrar-drawer"].cajita-close-btn');

const card = '[data-antojo-id="red-velvet"]';
await p.click(`${card} [data-accion="cantidad-tarjeta"][data-delta="1"]`);
await p.click(`${card} [data-accion="cantidad-tarjeta"][data-delta="1"]`);
await p.click(`${card} [data-accion="cantidad-tarjeta"][data-delta="-1"]`);
ok((await p.textContent("#qty-val-red-velvet")) === "2", "cantidad en la tarjeta (+ + −) = 2");
await p.click(`${card} [data-accion="agregar-tarjeta"]`);
ok((await p.textContent(".header-cart-badge")) === "2", "agregar a la bandeja (2 piezas)");
await p.click('.header-actions-group [data-accion="abrir-bandeja"]');
ok(await hay("#cajitaModalOverlay.open"), "abrir bandeja");
await p.click('[data-accion="cantidad-bandeja"][data-delta="1"]');
ok((await p.textContent(".cajita-item-row .qty-val")) === "3", "+ en la bandeja = 3");
await p.click('[data-accion="cantidad-bandeja"][data-delta="-1"]');
ok((await p.textContent(".cajita-item-row .qty-val")) === "2", "− en la bandeja = 2");
await p.click('#cajitaModalOverlay [data-accion="cerrar-bandeja"].cajita-close-btn');
ok(!(await hay("#cajitaModalOverlay.open")), "cerrar bandeja con ×");
await p.click('.app-bottom-nav [data-accion="abrir-bandeja"]');
await p.click('[data-accion="quitar-bandeja"]');
ok((await p.evaluate(() => JSON.parse(localStorage.getItem("corazon_bandeja_antojos") || "{}")))["red-velvet"] === undefined, "quitar de la bandeja");

await p.goto(B + "/disenar", { waitUntil: "networkidle" });
await p.click('[data-accion="precargar-diseno"][data-ref="pasteles/pastel-dragon-ball"]');
await p.locator("#referenciaDiseno:not([hidden])").waitFor({ timeout: 10000 });
ok((await p.textContent("#referenciaDisenoNombre")).includes("Pastel Dragon Ball"), "cargar un estilo en el cotizador (tarjeta “Diseño de referencia”)");

await p.evaluate(() => window.addEventListener("click", (e) => { if (e.target.closest("a[href*='wa.me']")) e.preventDefault(); }, true));
await p.click(".whatsapp-float");
const ev = await p.evaluate(() => dataLayer.filter((a) => a[0] === "event" && a[1] === "click_whatsapp").map((a) => a[2].origen));
ok(ev.includes("flotante"), `GA: click_whatsapp con origen (${ev.join(",")})`);
ok(await p.evaluate(() => typeof window.va === "function"), "cola de Vercel Analytics lista");

ok(errores.length === 0, `sin errores de JS ${errores.join(" | ")}`);
console.log(fallos ? `${fallos} FALLAS` : "TODO OK");
await br.close(); srv.close();
