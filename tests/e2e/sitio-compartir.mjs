// Pruebas del botón Compartir. Uso: node compartir.mjs <dist> [capturas]
import fs from "node:fs";
import { chromium } from "playwright-core";
import { startServer, CHROME } from "./_comun.mjs";
const [root, out] = process.argv.slice(2);
if (out) fs.mkdirSync(out, { recursive: true });
const srv = await startServer(root, 5270);
const B = "http://127.0.0.1:5270";
const br = await chromium.launch({ executablePath: CHROME });
let fallos = 0;
const ok = (c, m) => { console.log(`${c ? "  OK  " : "  FALLA"} ${m}`); if (!c) fallos++; };
const PROD = "https://www.corazondcoco.com/catalogo/pasteles/pastel-dragon-ball";

async function ctxCon({ share, ancho = 390 }) {
  const ctx = await br.newContext({ viewport: { width: ancho, height: 844 }, isMobile: ancho < 800, hasTouch: ancho < 800 });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: B });
  await ctx.route(/google-analytics|googletagmanager|_vercel/, (r) => r.abort());
  await ctx.addInitScript((conShare) => {
    if (conShare) { navigator.share = async (datos) => { window.__compartido = datos; }; }
    else { try { delete Navigator.prototype.share; } catch (e) {} navigator.share = undefined; }
  }, share);
  return ctx;
}

for (const share of [true, false]) {
  const etiqueta = share ? "con hoja nativa" : "sin hoja nativa (copiar)";
  // Modal del catálogo
  let ctx = await ctxCon({ share });
  let p = await ctx.newPage();
  await p.goto(B + "/catalogo", { waitUntil: "networkidle" });
  await p.evaluate(() => document.querySelector('#catalogo a[href="/catalogo/pasteles/pastel-dragon-ball"]').click());
  await p.waitForTimeout(300);
  if (out && share) await p.screenshot({ path: `${out}/modal-390.png` });
  await p.click("#modalCompartir");
  await p.waitForTimeout(400);
  if (share) {
    const d = await p.evaluate(() => window.__compartido);
    ok(d && d.url === PROD && d.title === "Pastel Dragon Ball", `modal ${etiqueta}: url=${d && d.url}`);
  } else {
    const copiado = await p.evaluate(() => navigator.clipboard.readText());
    ok(copiado === PROD, `modal ${etiqueta}: portapapeles=${copiado}`);
    ok((await p.textContent("#antojoToast")).includes("Enlace copiado"), "modal: aviso 'Enlace copiado'");
  }
  const ev = await p.evaluate(() => dataLayer.filter((a) => a[0] === "event" && a[1] === "compartir").map((a) => a[2].metodo));
  ok(ev.length === 1, `GA: evento compartir (${ev.join(",")})`);
  await ctx.close();

  // Página de producto
  ctx = await ctxCon({ share });
  p = await ctx.newPage();
  await p.goto(B + "/catalogo/pasteles/pastel-dragon-ball", { waitUntil: "networkidle" });
  await p.click('.producto-detalle [data-accion="compartir"]');
  await p.waitForTimeout(400);
  if (share) {
    const d = await p.evaluate(() => window.__compartido);
    ok(d && d.url === PROD, `producto ${etiqueta}: url=${d && d.url}`);
  } else {
    ok((await p.evaluate(() => navigator.clipboard.readText())) === PROD, `producto ${etiqueta}: enlace copiado`);
  }
  if (out && share) await p.locator(".producto-detalle").screenshot({ path: `${out}/producto-390.png` });
  await ctx.close();
}

if (out) {
  const ctx = await ctxCon({ share: true, ancho: 1440 });
  const p = await ctx.newPage();
  await p.goto(B + "/catalogo", { waitUntil: "networkidle" });
  await p.evaluate(() => document.querySelector('#catalogo a[href="/catalogo/pasteles/pastel-dragon-ball"]').click());
  await p.mouse.move(5, 890); await p.waitForTimeout(400);
  await p.screenshot({ path: `${out}/modal-1440.png` });
  await p.goto(B + "/catalogo/pasteles/pastel-dragon-ball", { waitUntil: "networkidle" });
  await p.locator(".producto-detalle").screenshot({ path: `${out}/producto-1440.png` });
  await ctx.close();
}
console.log(fallos ? `${fallos} FALLAS` : "TODO OK");
await br.close(); srv.close();
