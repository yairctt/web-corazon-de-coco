// Campos de Supabase que el sitio publica (rama campos-reales): favoritos, formas de pago, precios por tamaño,
// días de anticipación y horario en el JSON-LD. Lee el dist/ de dev y compara con los datos de dev.
// Uso: node sitio-campos.mjs <dist>
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { createClient } from "@supabase/supabase-js";
import { startServer, CHROME } from "./_comun.mjs";
import { esperar } from "./_esperar.mjs";
import { proyecto } from "../../scripts/lib/entorno.mjs";

const [root] = process.argv.slice(2);
const srv = await startServer(root, 5260);
const B = "http://127.0.0.1:5260";
const br = await chromium.launch({ executablePath: CHROME });
const dev = proyecto("dev");
const publico = createClient(dev.url, dev.publishable, { auth: { persistSession: false } });
let fallos = 0;
const ok = (c, m) => { console.log(`${c ? "  OK  " : "  FALLA"} ${m}`); if (!c) fallos++; };
const BLOQUEAR = /google-analytics\.com|analytics\.google\.com|google\.com\/(g|ccm)\/collect|googletagmanager\.com\/(g|td)\/|_vercel/;

async function pagina(ruta, modificar = {}, ancho = 390) {
  const movil = ancho < 768;
  const ctx = await br.newContext({ viewport: { width: ancho, height: 844 }, isMobile: movil, hasTouch: movil });
  await ctx.route(BLOQUEAR, (r) => r.abort());
  for (const [tabla, fn] of Object.entries(modificar)) {
    await ctx.route(new RegExp(`/rest/v1/${tabla}\\?`), async (route) => {
      // Si la prueba ya cerró la página con la consulta en camino, no pasa nada
      try {
        const res = await route.fetch();
        await route.fulfill({ response: res, json: fn(await res.json()) });
      } catch { /* página cerrada */ }
    });
  }
  const p = await ctx.newPage();
  const errores = [];
  p.on("pageerror", (e) => errores.push(e.message));
  await p.goto(B + ruta, { waitUntil: "domcontentloaded" });
  return { p, ctx, errores };
}

const { data: [aj] } = await publico.from("ajustes").select("*").eq("id", 1);
// Los destacados de una temporada con bloque en Inicio no se repiten en «Los favoritos»
const { data: catsInicio } = await publico.from("categorias").select("id").eq("temporada", true).eq("mostrar_en_inicio", true);
const { data: todosDestacados } = await publico.from("productos").select("nombre, categoria_id").eq("destacado", true).not("foto", "is", null);
const destacados = todosDestacados.filter((x) => !catsInicio.some((c) => c.id === x.categoria_id));
const html = (archivo) => fs.readFileSync(path.join(root, archivo), "utf8");

// 4. Favoritos
{
  const { p, ctx, errores } = await pagina("/");
  const n = await p.locator("#favoritos .boutique-product-card").count();
  if (destacados.length) {
    ok(n === Math.min(6, destacados.length), `Inicio: sección "Los favoritos" con ${n} tarjeta(s)`);
    ok(await p.locator("#favoritos .sello-favorito[aria-label='Favorito'][title='Favorito']").count() === n, "cada favorito lleva el sello con corazón");
    const orden = await p.evaluate(() => [...document.querySelectorAll("section")].map((s) => s.id || s.className));
    // Entre Rebanadas y Los favoritos solo pueden ir los bloques de temporada
    const entre = orden.slice(orden.indexOf("antojos") + 1, orden.indexOf("favoritos"));
    ok(orden.indexOf("favoritos") > orden.indexOf("antojos") && entre.every((id) => id.startsWith("temporada-")), "la sección va debajo de Rebanadas (y de las temporadas)");
  } else ok(n === 0 && !(await p.locator("#favoritos").count()), "sin destacados la sección no aparece");
  ok(errores.length === 0, `sin errores de JS ${errores.join(" | ")}`);
  await ctx.close();
}
if (destacados.length) {
  const { p, ctx } = await pagina("/catalogo");
  // En cada categoría, los favoritos van primero
  const bien = await p.evaluate(() => [...document.querySelectorAll(".boutique-category-section")].every((sec) => {
    const marcas = [...sec.querySelectorAll(".boutique-product-card")].map((c) => c.hasAttribute("data-favorito"));
    return marcas.indexOf(false) === -1 || !marcas.slice(marcas.indexOf(false)).includes(true);
  }));
  ok(bien, "catálogo: los favoritos van primero dentro de su categoría");
  await p.locator(".boutique-product-card[data-favorito]").first().click();
  await p.waitForSelector("#modalProducto.show");
  ok(await p.isVisible("#modalFavorito"), "modal: muestra el sello «Favorito»");
  await p.keyboard.press("Escape");
  await p.locator(".boutique-product-card:not([data-favorito])").first().click();
  await p.waitForSelector("#modalProducto.show");
  ok(!(await p.isVisible("#modalFavorito")), "modal: un producto normal no lo muestra");
  const href = await p.locator(".boutique-product-card[data-favorito]").first().getAttribute("href");
  ok(html(`${href.slice(1)}.html`).includes('class="sello-favorito"'), "página del producto: muestra el sello «Favorito»");
  await ctx.close();
}
// Etiqueta + sello en la misma tarjeta: nunca se enciman; la etiqueta larga va en una línea dentro del círculo
for (const ancho of [390, 1440]) {
  const { p, ctx } = await pagina("/catalogo", {}, ancho);
  const r = await p.evaluate(() => {
    const cards = [...document.querySelectorAll(".boutique-product-card")];
    const fav = cards.find((c) => c.hasAttribute("data-favorito")), otra = cards.find((c) => !c.hasAttribute("data-favorito"));
    if (!fav || !otra) return null;
    // Caso extremo: etiqueta muy larga en un favorito (y en uno normal)
    const casos = [fav, otra].map((c) => {
      const cont = c.querySelector(".boutique-badge-container");
      let et = cont.querySelector(".boutique-badge");
      if (!et) { et = document.createElement("span"); et.className = "boutique-badge"; cont.prepend(et); }
      et.textContent = "Edición especial de temporada navideña con chocolate";
      return c;
    });
    const rect = (el) => el.getBoundingClientRect();
    const cruzan = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    return casos.map((c) => {
      const et = c.querySelector(".boutique-badge"), sello = c.querySelector(".sello-favorito");
      const re = rect(et), rc = rect(c.querySelector(".boutique-product-img-wrapper")), col = rect(c.parentElement);
      return {
        cruzan: sello ? cruzan(re, rect(sello)) : false,
        dentro: re.left >= rc.left - 0.5 && re.right <= rc.right + 0.5 && re.left >= col.left && re.right <= col.right,
        sello: sello ? rect(sello).width : 0,
        unaLinea: re.height < 30 && getComputedStyle(et).textOverflow === "ellipsis",
      };
    });
  });
  if (r) {
    ok(!r[0].cruzan, `${ancho}px: la etiqueta y el sello no se enciman`);
    ok(r[0].sello >= 34 && r[0].sello <= 46, `${ancho}px: sello de ~44 px (${r[0].sello})`);
    ok(r.every((x) => x.dentro && x.unaLinea), `${ancho}px: etiqueta larga en una línea con elipsis, dentro del círculo`);
  }
  await ctx.close();
}

// 5. Formas de pago en /contacto (pre-render y en vivo)
{
  const esperado = (aj.metodos_pago || []);
  const { p, ctx, errores } = await pagina("/contacto");
  const visible = await p.isVisible('[data-cdc="formas-pago-item"]');
  const texto = (await p.textContent('[data-cdc="formas-pago"]')).trim();
  ok(esperado.length ? visible && esperado.every((m) => texto.toLowerCase().includes(m.toLowerCase())) : !visible, `contacto: «Formas de pago» (${texto || "oculta"})`);
  ok(errores.length === 0, `sin errores de JS ${errores.join(" | ")}`);
  await ctx.close();
  const vacio = await pagina("/contacto", { ajustes: (d) => d.map((a) => ({ ...a, metodos_pago: [] })) });
  await esperar(vacio.p, () => document.documentElement.dataset.cdcEnVivo);
  ok(!(await vacio.p.isVisible('[data-cdc="formas-pago-item"]')), "contacto: sin métodos de pago la fila desaparece");
  await vacio.ctx.close();
  const otros = await pagina("/contacto", { ajustes: (d) => d.map((a) => ({ ...a, metodos_pago: ["Efectivo", "Vales"] })) });
  await esperar(otros.p, () => document.documentElement.dataset.cdcEnVivo);
  ok((await otros.p.textContent('[data-cdc="formas-pago"]')).trim() === "Efectivo y vales", "contacto: incluye los «otros» métodos en vivo (estilo oración)");
  await otros.ctx.close();
}

// 6. /disenar: "Desde $X" en cada tamaño con precio (pre-render y en vivo)
{
  const { textoPrecioDesde } = await import("../../src/js/comun/sitio.mjs");
  const { CLAVES_TAMANO, precioTamano } = await import("../../src/js/comun/tamanos.mjs");
  const { p, ctx, errores } = await pagina("/disenar");
  for (const k of CLAVES_TAMANO) {
    const esperado = textoPrecioDesde(precioTamano(aj.precios_desde, k));
    const el = p.locator(`[data-precio-tamano="${k}"]`);
    const visto = (await el.isVisible()) ? (await el.textContent()).trim() : "";
    ok(visto === esperado, `/disenar ${k}: ${esperado || "sin precio"}`);
  }
  ok(errores.length === 0, `sin errores de JS ${errores.join(" | ")}`);
  await ctx.close();
  const vivo = await pagina("/disenar", { ajustes: (d) => d.map((a) => ({ ...a, precios_desde: { mediano: 650 } })) });
  await esperar(vivo.p, () => document.documentElement.dataset.cdcCalendario);
  ok((await vivo.p.textContent('[data-precio-tamano="mediano"]')).trim() === "Desde $650" && !(await vivo.p.isVisible('[data-precio-tamano="mini"]')), "/disenar: los precios se actualizan en vivo");
  await vivo.ctx.close();
}

// 7. Días de anticipación de Ajustes en los textos fijos
{
  const { fraseAnticipacion, tituloFechaEvento } = await import("../../src/js/comun/sitio.mjs");
  const d = aj.dias_anticipacion;
  ok(html("disenar.html").includes(tituloFechaEvento(d)), `/disenar: «${tituloFechaEvento(d)}»`);
  const dirPasteles = path.join(root, "catalogo", "pasteles");
  const unaPagina = fs.readdirSync(dirPasteles).find((f) => f.endsWith(".html") && f !== "index.html");
  ok(html(path.join("catalogo", "pasteles", unaPagina)).includes(fraseAnticipacion(d)), `página de producto: «${fraseAnticipacion(d)}»`);
  ok(!/[Mm]ínimo 3 días|Pedidos con 3 días/.test(html("disenar.html")) || d === 3, "sin «3 días» fijos");
}

// 8. openingHours del JSON-LD desde el horario de Ajustes
{
  const { openingHours } = await import("../../src/js/comun/horario.mjs");
  const bloques = [...html("index.html").matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const bakery = bloques.find((b) => b["@type"] === "Bakery");
  ok(bakery && JSON.stringify(bakery.openingHours) === JSON.stringify(openingHours(aj.horario)), `JSON-LD openingHours = ${JSON.stringify(bakery && bakery.openingHours)}`);
}

// 9. Seguimiento de un pedido del panel (sin franja): muestra la hora
{
  const servicio = createClient(dev.url, dev.secret, { auth: { persistSession: false } });
  const { data: ped, error } = await servicio.from("pedidos")
    .insert({ cliente: "Prueba Campos Hora", tipo: "pastel", fecha: "2030-01-08", hora: "15:30", entrega: "recoger", estado: "confirmado" })
    .select("id, token_seguimiento").single();
  try {
    ok(!error, `pedido de prueba creado ${error ? error.message : ""}`);
    const { p, ctx } = await pagina(`/pedido/${ped.token_seguimiento}`);
    await esperar(p, () => document.getElementById("seguimiento").dataset.estado);
    const detalles = await p.textContent(".seguimiento-detalles");
    ok(/Hora\s*3:30 PM/.test(detalles) && !/Horario/.test(detalles), "seguimiento: sin franja muestra la hora (3:30 PM)");
    await ctx.close();
  } finally {
    if (ped) await servicio.from("pedidos").delete().eq("id", ped.id);
  }
}

// Teléfono (tel:) desde ajustes.whatsapp en el HTML publicado
{
  const { enlaceTel, telefonoVisible, telefonoCorto } = await import("../../src/js/comun/whatsapp.cjs");
  const h = html("contacto.html");
  const tels = [...h.matchAll(/href="(tel:[^"]+)"/g)].map((m) => m[1]);
  ok(tels.length >= 2 && tels.every((t) => t === enlaceTel(aj.whatsapp)), `tel: de Ajustes en top bar y pie (${[...new Set(tels)]})`);
  ok(h.includes(telefonoVisible(aj.whatsapp)) && h.includes(`al ${telefonoCorto(aj.whatsapp)} o`), "contacto: texto y descripción con el número de Ajustes");
  ok(html("index.html").includes(`"telephone": "${telefonoVisible(aj.whatsapp)}"`), "JSON-LD: telephone de Ajustes");
}

console.log(fallos ? `${fallos} FALLAS` : "TODO OK");
await br.close(); srv.close();
