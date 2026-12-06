// Página de producto (plantilla genérica) y visor de fotos con zoom, a 390 y 1440 px.
//   - Secciones: Cómo pedir (3 pasos), Datos útiles, Preguntas frecuentes (acordeón + JSON-LD FAQPage), relacionados
//   - Visor: lupa y foto -> dialog aria-modal; foco atrapado; Esc, ×, tocar fuera y deslizar hacia abajo lo cierran;
//     rueda acerca; en la vista rápida, Esc cierra solo el visor
//   - "Pedir este diseño" sigue igual (pasteles -> /disenar?diseno=…; otras categorías no lo tienen)
// Uso: node sitio-producto.mjs <dist>
import { chromium } from "playwright-core";
import { startServer, CHROME } from "./_comun.mjs";

const [root] = process.argv.slice(2);
const PORT = 5231, B = `http://127.0.0.1:${PORT}`;
const srv = await startServer(root, PORT);
const br = await chromium.launch({ executablePath: CHROME });
let fallos = 0;
const ok = (cond, msg) => { console.log(`${cond ? "  OK  " : "  FALLA"} ${msg}`); if (!cond) fallos++; };
const PASTEL = "/catalogo/pasteles/pastel-dragon-ball";

for (const [w, h, tag] of [[390, 844, "m"], [1440, 900, "d"]]) {
  console.log(`\n=== ${w}px ===`);
  const ctx = await br.newContext({ viewport: { width: w, height: h }, isMobile: tag === "m", hasTouch: tag === "m" });
  await ctx.route(/google-analytics\.com|analytics\.google\.com|google\.com\/(g|ccm)\/collect|googletagmanager\.com\/(g|td)\/|_vercel/, (r) => r.abort());
  const p = await ctx.newPage();
  const errores = [];
  p.on("pageerror", (e) => errores.push(e.message));
  const visorAbierto = () => p.evaluate(() => { const v = document.querySelector(".visor-foto"); return !!v && !v.hidden; });
  const foco = () => p.evaluate(() => document.activeElement && (document.activeElement.id || document.activeElement.className));

  // 1. Secciones de la página
  await p.goto(B + PASTEL, { waitUntil: "networkidle" });
  const titulos = await p.$$eval(".producto-info h2", (a) => a.map((x) => x.textContent.trim()));
  ok(titulos.join("|") === "Cómo pedir|Datos útiles|Preguntas frecuentes", `secciones: ${titulos.join(", ")}`);
  ok((await p.$$(".producto-pasos li")).length === 3, "3 pasos en Cómo pedir");
  const datos = await p.$$eval(".producto-datos strong", (a) => a.map((x) => x.textContent.trim()));
  ok(datos.includes("Anticipación") && datos.some((d) => /recoger/i.test(d)), `datos útiles: ${datos.join(", ")}`);
  const nFaq = (await p.$$(".producto-faq details")).length;
  ok(nFaq >= 4 && nFaq <= 5, `${nFaq} preguntas frecuentes`);
  const ld = await p.$$eval('script[type="application/ld+json"]', (a) => a.map((x) => JSON.parse(x.textContent)));
  const faq = ld.flatMap((j) => j["@graph"] || [j]).find((x) => x["@type"] === "FAQPage");
  ok(faq && faq.mainEntity.length === nFaq, "JSON-LD FAQPage con las mismas preguntas");
  ok((await p.getAttribute(".producto-faq details", "open")) === null, "acordeón cerrado al cargar");
  await p.click(".producto-faq summary");
  ok(await p.isVisible(".producto-faq details p"), "tocar la pregunta muestra la respuesta");
  ok((await p.getAttribute(".producto-detalle [data-pedir-diseno]", "href")) === "/disenar?diseno=pasteles/pastel-dragon-ball", "Pedir este diseño sin cambios");
  const wa = await p.getAttribute('.producto-detalle a[data-wa-origen="producto"]', "href");
  ok(/wa\.me\/\d+\?text=.*Pastel%20Dragon%20Ball/.test(wa), "Pedir por WhatsApp con el nombre del producto");
  ok(await p.isVisible(".producto-info ~ section .boutique-product-card"), "También te puede gustar");
  const nota = (await p.textContent(".producto-detalle-nota")).trim();
  ok(/^Pídelo tal cual o con tus cambios y te confirmamos precio y disponibilidad por WhatsApp\./.test(nota) && !/pastel|sabor/i.test(nota), `nota genérica: ${nota}`);

  // Columna de texto: en móvil todo centrado (precio igual que la descripción); en escritorio, a la izquierda del bloque
  const alineacion = (raiz) => p.evaluate((raiz) => {
    const q = (s) => document.querySelector(`${raiz} ${s}`);
    const centro = (e) => { const r = e.getBoundingClientRect(); return r.left + r.width / 2; };
    const precio = q(".producto-precio"), desc = q(".boutique-modal-desc");
    return { precio: getComputedStyle(precio).textAlign, desc: getComputedStyle(desc).textAlign, mismaCaja: Math.abs(centro(precio) - centro(desc)) < 2 && Math.abs(precio.getBoundingClientRect().left - desc.getBoundingClientRect().left) < 2 };
  }, raiz);
  const esperado = tag === "m" ? "center" : "left";
  const conPrecio = "/catalogo/pasteles/mini-pastel-cumple-mes";
  await p.goto(B + conPrecio, { waitUntil: "networkidle" });
  const ap = await alineacion(".producto-detalle");
  ok(ap.precio === ap.desc && ap.precio === esperado && ap.mismaCaja, `página: precio y descripción alineados (${ap.precio}/${ap.desc})`);

  // Al final de la página, el botón flotante de WhatsApp y el dock no tapan texto ni botones
  await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await p.waitForTimeout(200);
  const tapados = await p.evaluate(() => {
    const flot = [...document.querySelectorAll(".whatsapp-float, .app-bottom-nav")].filter((e) => getComputedStyle(e).display !== "none").map((e) => e.getBoundingClientRect());
    const cruza = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    return [...document.querySelectorAll("footer *")].filter((el) => (el.matches("a, button") || [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
      && flot.some((f) => cruza(el.getBoundingClientRect(), f))).map((el) => el.textContent.trim().slice(0, 30));
  });
  ok(tapados.length === 0, `el botón flotante no tapa el final de la página ${tapados.join(" | ")}`);
  await p.goto(B + PASTEL, { waitUntil: "networkidle" });

  // 2. Visor desde la lupa
  await p.click(".producto-detalle .foto-ampliar");
  await p.waitForTimeout(300);
  ok(await visorAbierto(), "la lupa abre el visor");
  ok((await p.getAttribute(".visor-foto", "aria-modal")) === "true" && (await p.getAttribute(".visor-foto", "role")) === "dialog", "role=dialog y aria-modal");
  ok(/visor-cerrar/.test(await foco()), "foco en el botón de cerrar");
  await p.keyboard.press("Tab"); await p.keyboard.press("Shift+Tab");
  ok(/visor-cerrar/.test(await foco()), "el foco no sale del visor");
  const grande = await p.getAttribute(".producto-detalle .foto-ampliar", "data-foto-grande");
  await p.waitForFunction((u) => document.querySelector(".visor-img").src.endsWith(u), grande);
  ok(true, "carga la foto grande");
  if (tag === "d") {
    await p.mouse.move(w / 2, h / 2); await p.mouse.wheel(0, -300); await p.waitForTimeout(200);
    const t = await p.$eval(".visor-img", (i) => i.style.transform);
    const escala = Number((t.match(/scale\(([\d.]+)\)/) || [])[1]);
    ok(escala > 1, `la rueda acerca: ${t}`);
  }
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  ok(!(await visorAbierto()) && /foto-ampliar/.test(await foco()), "Esc cierra y el foco vuelve a la lupa");

  // tocar la foto -> abre; × cierra
  await p.click(".producto-detalle [data-ampliar]");
  await p.waitForTimeout(200);
  ok(await visorAbierto(), "tocar la foto abre el visor");
  await p.click(".visor-cerrar"); await p.waitForTimeout(100);
  ok(!(await visorAbierto()), "× cierra");

  // tocar fuera de la foto cierra
  await p.click(".producto-detalle .foto-ampliar"); await p.waitForTimeout(200);
  // un punto fuera de la foto: debajo (teléfono) o a un lado (escritorio)
  const caja = await p.$eval(".visor-img", (i) => { const r = i.getBoundingClientRect(); return { left: r.left, bottom: r.bottom }; });
  const [xFuera, yFuera] = caja.bottom + 20 < h ? [30, caja.bottom + 20] : [Math.max(5, caja.left - 20), h / 2];
  await p.mouse.click(xFuera, yFuera); await p.waitForTimeout(450);
  ok(!(await visorAbierto()), "tocar fuera cierra");

  // deslizar hacia abajo cierra (punteros táctiles)
  await p.click(".producto-detalle .foto-ampliar"); await p.waitForTimeout(200);
  await p.evaluate(() => {
    const v = document.querySelector(".visor-foto");
    const ev = (t, y) => v.dispatchEvent(new PointerEvent(t, { pointerId: 7, pointerType: "touch", clientX: 200, clientY: y, bubbles: true, isPrimary: true }));
    ev("pointerdown", 300); for (let y = 320; y <= 500; y += 30) ev("pointermove", y); ev("pointerup", 500);
  });
  await p.waitForTimeout(100);
  ok(!(await visorAbierto()), "deslizar hacia abajo cierra");
  ok(await p.evaluate(() => getComputedStyle(document.documentElement).overflow !== "hidden"), "la página vuelve a desplazarse");

  // 3. Otra categoría: misma plantilla, sin "Pedir este diseño"
  await p.goto(B + "/catalogo/cupcakes", { waitUntil: "networkidle" });
  await p.goto(B + (await p.getAttribute("a.boutique-product-card", "href")), { waitUntil: "networkidle" });
  ok((await p.$$(".producto-info h2")).length === 3 && !(await p.$(".producto-detalle [data-pedir-diseno]")), "cupcakes: mismas secciones y sin Pedir este diseño");

  // 4. Vista rápida del catálogo: lupa del modal; Esc cierra solo el visor
  await p.goto(B + "/catalogo", { waitUntil: "networkidle" });
  await p.click(`#catalogo a.boutique-product-card[href="${PASTEL}"]`);
  await p.waitForTimeout(400);
  ok((await p.getAttribute("#modalAmpliar", "data-foto-alt")) === "Pastel Dragon Ball", "la lupa del modal trae la foto del producto");
  await p.click("#modalAmpliar"); await p.waitForTimeout(200);
  ok(await visorAbierto(), "la lupa del modal abre el visor");
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  ok(!(await visorAbierto()) && await p.evaluate(() => !!document.querySelector("#modalProducto.show")), "Esc cierra el visor y deja la vista rápida");
  ok((await p.getAttribute("#modalPedirDiseno", "href")) === "/disenar?diseno=pasteles/pastel-dragon-ball", "Pedir este diseño del modal sin cambios");
  await p.keyboard.press("Escape"); await p.waitForTimeout(300);
  await p.click(`#catalogo a.boutique-product-card[href="${conPrecio}"]`); await p.waitForTimeout(400);
  const am = await alineacion("#modalProducto");
  ok(am.precio === am.desc && am.precio === esperado && am.mismaCaja, `modal: precio y descripción alineados (${am.precio}/${am.desc})`);
  if (tag === "m") {
    const div = await p.$eval("#modalProducto .boutique-modal-divider", (d) => { const r = d.getBoundingClientRect(), c = d.parentElement.getBoundingClientRect(); return Math.abs((r.left + r.right) / 2 - (c.left + c.right) / 2); });
    ok(div < 2, `modal: divisor centrado bajo el título (${div.toFixed(1)} px)`);
  }

  ok(errores.length === 0, `sin errores de JS ${errores.join(" | ")}`);
  await ctx.close();
}
console.log(`\n${fallos ? fallos + " FALLAS" : "TODO OK"}`);
await br.close(); srv.close();
