// Pedido desde la web a 390 px: rebanadas desde la bandeja y pastel desde el cotizador.
// /api/pedido corre en local contra Supabase DEV y Turnstile usa la clave de prueba (siempre aprueba).
// Uso: node tests/e2e/pedido-web.mjs <dist> [capturas]
import fs from "node:fs";
import crypto from "node:crypto";
import { chromium } from "playwright-core";
import { createClient } from "@supabase/supabase-js";
import { startServer, CHROME, exigirDistDev } from "./_comun.mjs";
import { proyecto, leerEnv } from "../../scripts/lib/entorno.mjs";

const [root = "dist", out] = process.argv.slice(2);
if (out) fs.mkdirSync(out, { recursive: true });
const dev = proyecto("dev");
exigirDistDev(root, new URL(dev.url).hostname.split(".")[0]);
const servicio = createClient(dev.url, dev.secret, { auth: { persistSession: false } });
const MARCA = `Prueba Web ${crypto.randomUUID().slice(0, 6).replace(/\d/g, (d) => "ghijklmnop"[d])}`; // solo letras: es un nombre válido
const telefono = () => `288${crypto.randomInt(1000000, 9999999)}`;

// El límite de 3 pedidos por hora cuenta por conexión: se borran las huellas de la conexión local (solo dev)
const sal = leerEnv().HASH_SALT;
const limpiarLimites = () => servicio.from("intentos_pedido").delete()
  .in("ip_hash", ["127.0.0.1", "::ffff:127.0.0.1", "::1"].map((ip) => crypto.createHmac("sha256", sal).update(`ip:${ip}`).digest("base64url")));
await limpiarLimites();

let fallos = 0;
const ok = (c, m) => { console.log(`${c ? "  OK  " : "  FALLA"} ${m}`); if (!c) fallos++; };

// Ajustes de prueba (se restauran al final): todos los días abiertos, domicilio activo
const { data: ajustesOriginales } = await servicio.from("ajustes").select("*").eq("id", 1).single();
const dia = { abre: "00:30", cierra: "23:59" };
await servicio.from("ajustes").update({
  horario: { lunes: dia, martes: dia, miercoles: dia, jueves: dia, viernes: dia, sabado: dia, domingo: dia },
  cerrado: false, domicilio_activo: true, dias_anticipacion: 3, capacidad_por_dia: null, rebanadas_limite_minutos: 60,
}).eq("id", 1);
const { data: zona } = await servicio.from("zonas_entrega").insert({ nombre: `${MARCA} Centro`, costo: 25, activa: true, orden: -1 }).select().single();

const srv = await startServer(root, 5320, { api: true });
const B = `http://127.0.0.1:${srv.puerto}`;
const br = await chromium.launch({ executablePath: CHROME });
const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await ctx.route(/google-analytics\.com|analytics\.google\.com|google\.com\/(g|ccm)\/collect|googletagmanager\.com\/(g|td)\//, (r) => r.abort());
await ctx.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => console.log(`CSP ${e.violatedDirective} ${e.blockedURI}`)));
const p = await ctx.newPage();
const csp = [], errores = [], pedidas = [];
p.on("console", (m) => { if (m.text().startsWith("CSP ")) csp.push(m.text()); });
p.on("pageerror", (e) => errores.push(e.message));
p.on("request", (r) => pedidas.push(r.url()));
const shot = (n) => out && p.screenshot({ path: `${out}/${n}.png` });

async function llenarYEnviar({ domicilio }) {
  if (domicilio) {
    await p.click('.pedido-opcion:has-text("A domicilio")');
    await p.selectOption("#pedidoZona", zona.id);
    await p.fill('textarea[name="direccion"]', "Calle de prueba 10");
  }
  await p.fill('input[name="nombre"]', `${MARCA} Cliente`);
  await p.fill('input[name="telefono"]', telefono());
  // Sin aceptar el aviso no se envía
  await p.click("#pedidoEnviar", { force: true }); // puede estar apagado (aria-disabled)
  await p.locator("#pedidoError-aviso_privacidad").waitFor();
  ok((await p.textContent("#pedidoError-aviso_privacidad")).includes("aviso de privacidad"), "sin aceptar el aviso de privacidad no se envía (mensaje junto a la casilla)");
  await p.check('input[name="aviso_privacidad"]');
  // Turnstile (clave de prueba): espera a que entregue su token
  // (se sondea: la CSP del sitio no permite waitForFunction, que usa eval)
  for (let i = 0; i < 60; i++) {
    if (await p.locator('#pedidoTurnstile input[name="cf-turnstile-response"]').evaluateAll((els) => els.some((e) => e.value)).catch(() => false)) break;
    await p.waitForTimeout(500);
  }
  await shot(`formulario-${domicilio ? "domicilio" : "recoger"}`);
  await p.click("#pedidoEnviar", { force: true }); // puede estar apagado (aria-disabled)
  await p.locator(".pedido-folio").waitFor({ timeout: 20000 });
  return (await p.textContent(".pedido-folio")).trim();
}

try {
  // ---------------------------------------------------------------- Rebanadas desde la bandeja
  await p.goto(B + "/", { waitUntil: "load" });
  await p.waitForTimeout(1500);
  ok(!pedidas.some((u) => /\/assets\/js\/pedido\.|challenges\.cloudflare\.com/.test(u)), "la portada no carga el formulario ni Turnstile");
  await p.locator('[data-accion="agregar-tarjeta"]').first().click();
  await p.locator('[data-accion="agregar-tarjeta"]').nth(1).click();
  await p.click('.header-actions-group [data-accion="abrir-bandeja"]');
  await p.locator("#btnHacerPedidoCajita").waitFor();
  await shot("bandeja");
  ok(await p.locator("#btnPedirWhatsappCajita.secundario").isVisible(), "la bandeja conserva “Pedir por WhatsApp” como opción secundaria");
  await p.click("#btnHacerPedidoCajita");
  await p.locator(".pedido-overlay #pedidoDias input").first().waitFor({ timeout: 15000 });
  ok(pedidas.some((u) => /\/assets\/js\/pedido\./.test(u)), "el formulario se descarga al tocar “Hacer pedido”");
  await p.locator('#pedidoFranjas input[name="franja"]').first().waitFor();
  const folioR = await llenarYEnviar({ domicilio: true });
  ok(/^CC-\d{4,}$/.test(folioR), `pedido de rebanadas con folio ${folioR}`);
  await shot("confirmacion-rebanadas");
  const wa = await p.getAttribute(".pedido-wa", "href");
  ok(decodeURIComponent(wa).includes(folioR), "“Confirmar ahora por WhatsApp” incluye el folio");
  {
    const { data: [aj] } = await servicio.from("ajustes").select("metodos_pago").eq("id", 1);
    const linea = await p.locator(".pedido-metodos-pago").count() ? (await p.textContent(".pedido-metodos-pago")).trim() : "";
    ok((aj.metodos_pago || []).length ? aj.metodos_pago.every((m) => linea.includes(m)) && linea.startsWith("Aceptamos:") : !linea, `confirmación: «Aceptamos: …» según Ajustes (${linea || "sin métodos"})`);
  }
  ok(/^\/pedido\/[A-Za-z0-9_-]{20,}$/.test(await p.getAttribute('.pedido-confirmacion a.pedido-alterno', "href")), "enlace de seguimiento con token");
  const { data: pr } = await servicio.from("pedidos").select("id, tipo, origen, estado, entrega, costo_envio, zona_id").eq("folio", folioR).single();
  ok(pr && pr.tipo === "rebanadas" && pr.origen === "web" && pr.estado === "nuevo" && pr.entrega === "domicilio" && Number(pr.costo_envio) === 25, "guardado: rebanadas, web, nuevo, domicilio con envío $25");
  const { data: items } = await servicio.from("pedido_items").select("cantidad").eq("pedido_id", pr.id);
  ok(items.length === 2, "con las 2 rebanadas de la bandeja");
  ok((await p.textContent("#bandejaNumBubble")).trim() === "0", "la bandeja queda vacía");
  const enlace = await p.getAttribute(".pedido-confirmacion a.pedido-alterno", "href");
  await p.click('.pedido-confirmacion [data-accion-pedido="cerrar"]');

  // ---------------------------------------------------------------- Seguimiento /pedido/<token>
  const antesSeg = pedidas.length;
  await p.goto(B + enlace, { waitUntil: "load" });
  await p.locator(".seguimiento-folio").waitFor({ timeout: 15000 });
  ok((await p.textContent(".seguimiento-folio")).trim() === folioR, "seguimiento: muestra el folio");
  ok((await p.textContent(".seguimiento-chip")).trim() === "Recibido", "seguimiento: estado Recibido");
  const texto = await p.locator("#seguimiento").innerText();
  ok(!texto.includes("Calle de prueba") && !/288\d{7}/.test(texto), "seguimiento: no muestra dirección ni teléfono");
  ok((await p.getAttribute('meta[name="robots"]', "content")) === "noindex, nofollow", "seguimiento: noindex");
  ok((await p.getAttribute('meta[name="referrer"]', "content")) === "no-referrer", "seguimiento: sin referer hacia otros sitios");
  await p.waitForTimeout(1500);
  ok(!pedidas.slice(antesSeg).some((u) => /google|_vercel\/insights/.test(u)), "seguimiento: no carga Analytics ni Insights (el token no sale del sitio)");
  ok(decodeURIComponent(await p.getAttribute(".seguimiento-wa", "href")).includes(folioR), "seguimiento: WhatsApp con el folio");
  await shot("seguimiento-recibido");
  await servicio.from("pedidos").update({ estado: "listo" }).eq("folio", folioR);
  await p.reload({ waitUntil: "load" });
  await p.locator('.seguimiento-chip:has-text("Listo")').waitFor({ timeout: 15000 });
  ok((await p.locator(".seguimiento-pasos li.hecho").count()) === 3, "seguimiento: pasos anteriores marcados como hechos");
  await shot("seguimiento-listo");
  await servicio.from("pedidos").update({ estado: "cancelado" }).eq("folio", folioR);
  await p.reload({ waitUntil: "load" });
  await p.locator('.seguimiento-chip:has-text("Cancelado")').waitFor({ timeout: 15000 });
  ok((await p.locator(".seguimiento-pasos").count()) === 0 && (await p.textContent(".seguimiento-descripcion")).includes("canceló"), "seguimiento: pedido cancelado se explica sin pasos");
  await p.goto(B + "/pedido/token-que-no-existe-0000000", { waitUntil: "load" });
  await p.locator('#seguimiento[data-estado="no-encontrado"]').waitFor({ timeout: 15000 });
  ok(true, "seguimiento: enlace inválido muestra “No encontramos este pedido”");

  // ---------------------------------------------------------------- Pastel desde el cotizador
  await p.goto(B + "/disenar", { waitUntil: "load" });
  for (let i = 0; i < 40 && !(await p.evaluate(() => document.documentElement.dataset.cdcCalendario === "ok")); i++) await p.waitForTimeout(250);
  await p.click('.builder-tamano-card[data-tamano="grande"]');
  await p.locator("#btnEnviarPedidoPastel").scrollIntoViewIfNeeded();
  await shot("cotizador-botones");
  await p.click("#btnEnviarPedidoPastel", { force: true }); // puede estar apagado (aria-disabled)
  await p.locator(".pedido-fecha-fija").waitFor({ timeout: 15000 });
  await p.locator('#pedidoFranjas input[name="franja"]').first().waitFor();
  ok((await p.textContent(".pedido-resumen-pastel")).includes("Grande"), "el formulario muestra el pastel elegido");
  const folioP = await llenarYEnviar({ domicilio: false });
  await shot("confirmacion-pastel");
  const { data: pp } = await servicio.from("pedidos").select("tipo, cotizacion, aparta_hasta, entrega").eq("folio", folioP).single();
  ok(pp && pp.tipo === "pastel" && pp.cotizacion.tamano === "Grande" && pp.aparta_hasta && pp.entrega === "recoger", `pastel ${folioP}: cotización guardada y día apartado 24 h`);
  ok((await p.textContent(".pedido-confirmacion")).includes("apartamos"), "la confirmación explica el apartado de 24 h");

  // ---------------------------------------------------------------- Aviso de privacidad
  await p.goto(B + "/aviso-de-privacidad", { waitUntil: "load" });
  ok((await p.textContent("h1")).includes("Aviso de privacidad"), "página /aviso-de-privacidad");
  ok(!(await p.locator("body").innerText()).includes("TODO"), "la marca TODO no se ve en la página");
  const secciones = await p.locator(".aviso-texto h2").allTextContents();
  ok(["Responsable", "Datos que se recaban", "Finalidades", "Transferencias y encargados", "Conservación", "Derechos ARCO", "Cookies y analítica", "Cambios al aviso"]
    .every((t, i) => (secciones[i] || "").includes(t)), "aviso: las 8 secciones en orden");
  // Formato de lectura en móvil (390) y escritorio (1440): texto a la izquierda, ancho ~65ch, viñetas junto al texto
  for (const ancho of [390, 1440]) {
    await p.setViewportSize({ width: ancho, height: 900 });
    const f = await p.evaluate(() => {
      const art = document.querySelector(".aviso-texto");
      const li = art.querySelector("li");
      const r = document.createRange(); r.selectNodeContents(li);
      const caja = art.getBoundingClientRect(), texto = r.getClientRects()[0];
      const cero = document.createElement("span"); cero.textContent = "0".repeat(100); cero.style.cssText = "position:absolute;visibility:hidden;white-space:nowrap";
      art.appendChild(cero); const ch = cero.getBoundingClientRect().width / 100; cero.remove();
      return {
        alineado: ["left", "start"].includes(getComputedStyle(art).textAlign) && ["left", "start"].includes(getComputedStyle(li).textAlign),
        ancho: caja.width / ch, sangria: texto.left - caja.left, fuenteH2: getComputedStyle(art.querySelector("h2")).fontFamily,
      };
    });
    ok(f.alineado, `aviso ${ancho}px: texto y listas alineados a la izquierda`);
    ok(f.ancho <= 65.5, `aviso ${ancho}px: ancho de lectura (${f.ancho.toFixed(0)}ch; máximo 65ch)`);
    ok(f.sangria >= 10 && f.sangria <= 40, `aviso ${ancho}px: el texto de la viñeta empieza junto a ella (${f.sangria.toFixed(0)} px)`);
    ok(!/Dancing/.test(f.fuenteH2), `aviso ${ancho}px: subtítulos en letra de lectura`);
  }
  await p.setViewportSize({ width: 390, height: 844 });
} catch (e) {
  fallos++;
  console.log("  FALLA (excepción):", e.message.split("\n")[0]);
  await shot("error");
  console.log("  error del formulario:", await p.locator("#pedidoError").textContent().catch(() => "-"));
} finally {
  await servicio.from("pedidos").delete().like("cliente", `${MARCA}%`);
  await servicio.from("zonas_entrega").delete().eq("id", zona.id);
  await limpiarLimites();
  const { id, actualizado_en, ...aj } = ajustesOriginales;
  await servicio.from("ajustes").update(aj).eq("id", 1);
  await br.close();
  srv.close();
}
ok(csp.length === 0, `sin violaciones de CSP${csp.length ? ": " + csp.join(" | ") : ""}`);
ok(errores.length === 0, `sin errores de JS${errores.length ? ": " + errores.join(" | ") : ""}`);
console.log(fallos ? `${fallos} FALLAS` : "TODO OK");
process.exit(fallos ? 1 : 0);
