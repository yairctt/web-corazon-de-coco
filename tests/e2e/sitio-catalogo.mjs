// /catalogo y /catalogo/<categoria> comparten plantilla: filtros de categorías, tarjetas, vista rápida y visor.
// En cada una (390 y 1440 px):
//   - filtros = Catálogo completo + las categorías con productos (las mismas en ambas), con el actual marcado
//   - al final, el chip secundario "Rebanadas del día" -> /#antojos (contorno, no es filtro ni queda activo)
//   - clic normal en una tarjeta -> modal con la URL del producto; atrás lo cierra y deja la página; adelante lo reabre
//   - lupa del modal -> visor; Esc cierra solo el visor
//   - Ctrl+clic -> página del producto en otra pestaña (sin modal)
// Uso: node sitio-catalogo.mjs <dist>
import { chromium } from "playwright-core";
import { startServer, CHROME } from "./_comun.mjs";

const [root] = process.argv.slice(2);
const PORT = 5232, B = `http://127.0.0.1:${PORT}`;
const srv = await startServer(root, PORT);
const br = await chromium.launch({ executablePath: CHROME });
let fallos = 0;
const ok = (cond, msg) => { console.log(`${cond ? "  OK  " : "  FALLA"} ${msg}`); if (!cond) fallos++; };

for (const [w, h, tag] of [[390, 844, "m"], [1440, 900, "d"]]) {
  console.log(`\n=== ${w}px ===`);
  const ctx = await br.newContext({ viewport: { width: w, height: h }, isMobile: tag === "m", hasTouch: tag === "m" });
  await ctx.route(/google-analytics\.com|analytics\.google\.com|google\.com\/(g|ccm)\/collect|googletagmanager\.com\/(g|td)\/|_vercel/, (r) => r.abort());
  const p = await ctx.newPage();
  const errores = [];
  p.on("pageerror", (e) => errores.push(e.message));
  const ruta = () => new URL(p.url()).pathname;
  const modalAbierto = () => p.evaluate(() => !!document.querySelector("#modalProducto.show"));
  const visorAbierto = () => p.evaluate(() => { const v = document.querySelector(".visor-foto"); return !!v && !v.hidden; });
  const filtros = () => p.$$eval(".app-chips-scroll a.app-chip:not(.app-chip-secundario)",(a) => a.map((x) => x.getAttribute("href")));
  const activo = () => p.$$eval('.app-chips-scroll a.app-chip.active[aria-current="page"]', (a) => a.map((x) => x.getAttribute("href")));

  // Los filtros esperados salen de los títulos de categoría del catálogo completo (los genera el build desde Supabase)
  await p.goto(B + "/catalogo", { waitUntil: "networkidle" });
  const categorias = await p.$$eval("#catalogo .boutique-category-title a", (a) => a.map((x) => x.getAttribute("href")));
  const esperados = ["/catalogo", ...categorias];
  ok(categorias.length >= 2, `categorías visibles: ${categorias.join(", ")}`);

  for (const pagina of ["/catalogo", categorias[0]]) {
    console.log(`  -- ${pagina}`);
    await p.goto(B + pagina, { waitUntil: "networkidle" });
    ok(JSON.stringify(await filtros()) === JSON.stringify(esperados), `filtros: ${(await filtros()).join(", ")}`);
    ok(JSON.stringify(await activo()) === JSON.stringify([pagina]), `filtro activo: ${(await activo()).join(", ")}`);
    const rebanadas = await p.$$eval(".app-chips-scroll a.app-chip", (a) => { const x = a[a.length - 1]; return { href: x.getAttribute("href"), texto: x.textContent.trim(), sec: x.classList.contains("app-chip-secundario"), activo: x.classList.contains("active") || x.hasAttribute("aria-current"), fondo: getComputedStyle(x).backgroundColor }; });
    ok(rebanadas.href === "/#antojos" && rebanadas.texto === "Rebanadas del día" && rebanadas.sec && !rebanadas.activo, "chip Rebanadas del día al final, secundario y nunca activo");
    ok(rebanadas.fondo === "rgba(0, 0, 0, 0)", `chip Rebanadas sin relleno: ${rebanadas.fondo}`);
    ok((await p.$$("#catalogo a.boutique-product-card")).length > 0 && (await p.$$("#modalProducto")).length === 1, "tarjetas en #catalogo y un modal");

    // clic normal -> modal con la URL del producto
    const card = p.locator("#catalogo a.boutique-product-card").first();
    const href = await card.getAttribute("href");
    const nombre = await card.getAttribute("data-nombre");
    await card.click();
    await p.waitForTimeout(350);
    ok(await modalAbierto() && ruta() === href, `clic -> modal en ${ruta()}`);
    ok((await p.textContent("#modalNombre")).trim() === nombre, `modal de ${nombre}`);
    ok((await p.getAttribute("#modalVerDetalles", "href")) === href, "Ver detalles apunta al producto");

    // lupa -> visor; Esc cierra solo el visor
    await p.click("#modalAmpliar");
    await p.waitForTimeout(200);
    ok(await visorAbierto(), "la lupa abre el visor");
    await p.keyboard.press("Escape");
    await p.waitForTimeout(150);
    ok(!(await visorAbierto()) && await modalAbierto(), "Esc cierra el visor y deja el modal");

    // atrás cierra el modal y deja la página; adelante lo reabre; × vuelve a cerrarlo
    await p.goBack(); await p.waitForTimeout(350);
    ok(!(await modalAbierto()) && ruta() === pagina, `atrás cierra el modal: ${ruta()}`);
    await p.goForward(); await p.waitForTimeout(350);
    ok(await modalAbierto() && ruta() === href, `adelante lo reabre: ${ruta()}`);
    await p.click(".boutique-modal-close"); await p.waitForTimeout(350);
    ok(!(await modalAbierto()) && ruta() === pagina, `× cierra y vuelve a ${ruta()}`);

    // Ctrl+clic -> página del producto en otra pestaña, sin modal
    const [nueva] = await Promise.all([ctx.waitForEvent("page"), card.click({ modifiers: ["Control"] })]);
    await nueva.waitForLoadState();
    ok(new URL(nueva.url()).pathname === href, `Ctrl+clic abre la página: ${new URL(nueva.url()).pathname}`);
    ok(!(await modalAbierto()) && ruta() === pagina, "sin modal en la pestaña original");
    await nueva.close();
  }

  // los filtros navegan entre páginas
  await p.goto(B + categorias[0], { waitUntil: "networkidle" });
  await Promise.all([p.waitForURL("**/catalogo"), p.click('.app-chips-scroll a.app-chip[href="/catalogo"]')]);
  ok(ruta() === "/catalogo", "filtro Catálogo completo -> /catalogo");
  await Promise.all([p.waitForURL((u) => u.pathname === "/"), p.click(".app-chips-scroll a.app-chip-secundario")]);
  ok(new URL(p.url()).hash === "#antojos", "Rebanadas del día -> /#antojos");

  ok(errores.length === 0, `sin errores de JS ${errores.join(" | ")}`);
  await ctx.close();
}
console.log(`\n${fallos ? fallos + " FALLAS" : "TODO OK"}`);
await br.close(); srv.close();
