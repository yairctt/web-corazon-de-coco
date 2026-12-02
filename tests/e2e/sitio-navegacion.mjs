// Recorrido: / -> Catálogo -> tarjeta (modal) -> Ver detalles -> relacionado -> Volver, con "atrás" en cada paso.
// Uso: node navegacion.mjs <dist> <carpetaCapturas>
import fs from "node:fs";
import { chromium } from "playwright-core";
import { startServer, CHROME } from "./_comun.mjs";

const [root, out] = process.argv.slice(2);
if (out) fs.mkdirSync(out, { recursive: true });
const PORT = 5220, B = `http://127.0.0.1:${PORT}`;
const srv = await startServer(root, PORT);
const br = await chromium.launch({ executablePath: CHROME });
let fallos = 0;
const ok = (cond, msg) => { console.log(`${cond ? "  OK  " : "  FALLA"} ${msg}`); if (!cond) fallos++; };

for (const [w, h, tag] of [[390, 844, "m"], [1440, 900, "d"]]) {
  console.log(`\n=== ${w}px ===`);
  const ctx = await br.newContext({ viewport: { width: w, height: h }, isMobile: tag === "m", hasTouch: tag === "m" });
  await ctx.route(/google-analytics|googletagmanager|vercel-insights|_vercel/, (r) => r.abort());
  const p = await ctx.newPage();
  const errores = [];
  p.on("pageerror", (e) => errores.push(e.message));
  const ruta = () => new URL(p.url()).pathname + new URL(p.url()).hash;
  const modalAbierto = () => p.evaluate(() => !!document.querySelector("#modalProducto.show"));
  const h1 = () => p.textContent("h1");
  const esperar = () => p.waitForTimeout(350);

  // 1. Inicio -> Catálogo (dock)
  await p.goto(B + "/", { waitUntil: "networkidle" });
  await p.click('.app-bottom-nav a[href="/catalogo"]');
  await p.waitForURL("**/catalogo");
  ok(ruta() === "/catalogo", `Inicio -> Catálogo: ${ruta()}`);

  // 2. Tarjeta -> modal con URL del producto
  const card = p.locator('#catalogo a.boutique-product-card[href="/catalogo/pasteles/pastel-dragon-ball"]');
  await card.scrollIntoViewIfNeeded();
  await card.click();
  await esperar();
  ok(await modalAbierto(), "clic en tarjeta abre el modal");
  ok(ruta() === "/catalogo/pasteles/pastel-dragon-ball", `URL del modal: ${ruta()}`);
  ok((await p.getAttribute("#modalVerDetalles", "href")) === "/catalogo/pasteles/pastel-dragon-ball", "Ver detalles apunta al producto");
  if (out) await p.screenshot({ path: `${out}/modal-${tag}.png` });

  // 3. Atrás cierra el modal y se queda en el catálogo
  await p.goBack(); await esperar();
  ok(!(await modalAbierto()) && ruta() === "/catalogo", `atrás cierra el modal: ${ruta()}, modal=${await modalAbierto()}`);
  // adelante lo reabre
  await p.goForward(); await esperar();
  ok(await modalAbierto() && ruta() === "/catalogo/pasteles/pastel-dragon-ball", `adelante reabre el modal: ${ruta()}`);

  // 4. Cerrar con × vuelve a /catalogo; luego atrás sale a Inicio
  await p.click(".boutique-modal-close"); await esperar();
  ok(!(await modalAbierto()) && ruta() === "/catalogo", `× cierra y vuelve a /catalogo: ${ruta()}`);
  await card.click(); await esperar();
  await p.keyboard.press("Escape"); await esperar();
  ok(!(await modalAbierto()) && ruta() === "/catalogo", `Escape cierra y vuelve a /catalogo: ${ruta()}`);

  // 5. Ctrl+clic abre la página del producto en otra pestaña (sin modal)
  const [nueva] = await Promise.all([ctx.waitForEvent("page"), card.click({ modifiers: ["Control"] })]);
  await nueva.waitForLoadState();
  ok(new URL(nueva.url()).pathname === "/catalogo/pasteles/pastel-dragon-ball", `Ctrl+clic abre pestaña nueva: ${new URL(nueva.url()).pathname}`);
  ok(!(await modalAbierto()) && ruta() === "/catalogo", "Ctrl+clic no abre el modal ni cambia la URL");
  await nueva.close();

  // 6. Modal -> Ver detalles -> página del producto
  await card.click(); await esperar();
  await Promise.all([p.waitForURL("**/catalogo/pasteles/pastel-dragon-ball"), p.click("#modalVerDetalles")]);
  await p.waitForLoadState("networkidle");
  ok((await h1()).trim() === "Pastel Dragon Ball", `Ver detalles -> página del producto (H1: ${(await h1()).trim()})`);
  const migas = (await p.textContent(".producto-breadcrumb")).replace(/\s+/g, " ").trim();
  ok(migas === "Inicio › Catálogo › Pasteles › Pastel Dragon Ball", `breadcrumb: ${migas}`);
  ok(await p.isVisible('a.app-chip[href="/catalogo/pasteles"]'), "botón Volver al catálogo visible");
  const relacionados = await p.$$eval(".boutique-product-card", (a) => a.map((x) => x.getAttribute("href")));
  ok(relacionados.length === 4 && relacionados.every((u) => u.startsWith("/catalogo/pasteles/")), `4 relacionados de la misma categoría: ${relacionados.join(", ")}`);
  ok((await p.textContent(".producto-detalle ~ section h2")).trim() === "También te puede gustar", "título 'También te puede gustar'");
  ok(await p.isVisible(tag === "m" ? ".app-bottom-nav" : "footer.premium-footer"), "dock/footer presentes");
  if (out) await p.screenshot({ path: `${out}/producto-${tag}.png`, fullPage: true });

  // atrás desde el producto -> catálogo (sin modal), adelante -> producto
  await p.goBack(); await p.waitForLoadState(); await esperar();
  ok(ruta() === "/catalogo" && !(await modalAbierto()), `atrás desde producto -> catálogo sin modal: ${ruta()}, modal=${await modalAbierto()}`);
  await p.goForward(); await p.waitForLoadState(); await esperar();
  ok(ruta() === "/catalogo/pasteles/pastel-dragon-ball", `adelante -> producto: ${ruta()}`);

  // 7. Producto relacionado
  const rel = relacionados[0];
  await Promise.all([p.waitForURL("**" + rel), p.click(`.boutique-product-card[href="${rel}"]`)]);
  await p.waitForLoadState();
  ok(ruta() === rel, `relacionado abre su página: ${ruta()}`);
  await p.goBack(); await p.waitForLoadState(); await esperar();
  ok(ruta() === "/catalogo/pasteles/pastel-dragon-ball", `atrás desde relacionado -> producto anterior: ${ruta()}`);
  await p.goForward(); await p.waitForLoadState();

  // 8. Volver al catálogo -> página de la categoría
  await Promise.all([p.waitForURL("**/catalogo/pasteles"), p.click('a.app-chip[href="/catalogo/pasteles"]')]);
  await p.waitForLoadState("networkidle"); await esperar();
  ok(ruta() === "/catalogo/pasteles" && (await h1()).trim() === "Pasteles personalizados en Cosamaloapan", `Volver al catálogo -> ${ruta()} (H1: ${(await h1()).trim()})`);
  const migasCat = (await p.textContent(".producto-breadcrumb")).replace(/\s+/g, " ").trim();
  ok(migasCat === "Inicio › Catálogo › Pasteles", `breadcrumb de categoría: ${migasCat}`);
  ok((await p.$$(".boutique-product-card")).length === 52, "la categoría muestra sus 52 tarjetas");
  await p.goBack(); await p.waitForLoadState(); await esperar();
  ok(ruta() === rel, `atrás desde la categoría -> relacionado: ${ruta()}`);

  // 9. En el catálogo, el título de una categoría lleva a su página
  await p.goto(B + "/catalogo", { waitUntil: "networkidle" });
  await Promise.all([p.waitForURL("**/catalogo/cupcakes"), p.click('.boutique-category-title a[href="/catalogo/cupcakes"]')]);
  ok((await h1()).trim() === "Cupcakes personalizados en Cosamaloapan", `título de categoría -> ${ruta()} (H1: ${(await h1()).trim()})`);
  await p.goBack(); await p.waitForLoadState(); await esperar();
  ok(ruta() === "/catalogo", `atrás -> catálogo: ${ruta()}`);

  ok(errores.length === 0, `sin errores de JS ${errores.join(" | ")}`);
  await ctx.close();
}
console.log(`\n${fallos ? fallos + " FALLAS" : "TODO OK"}`);
await br.close(); srv.close();
