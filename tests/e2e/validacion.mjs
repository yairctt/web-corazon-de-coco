// Datos inválidos en los formularios a 390 px: pedido del sitio (bandeja), cotizador (/disenar) y alta de pedido del panel.
// Revisa: mensaje en español junto a cada campo, lo escrito no se borra, "Enviar" no se bloquea y enfoca el primer error,
// maxlength y contadores, el WhatsApp sin letras y que no se manda nada al servidor mientras haya errores.
// Uso: node tests/e2e/validacion.mjs <dist> [capturas]
import fs from "node:fs";
import { chromium } from "playwright-core";
import { createClient } from "@supabase/supabase-js";
import { startServer, CHROME, exigirDistDev } from "./_comun.mjs";
import { proyecto } from "../../scripts/lib/entorno.mjs";

const [root = "dist", out] = process.argv.slice(2);
if (out) fs.mkdirSync(out, { recursive: true });
const dev = proyecto("dev");
exigirDistDev(root, new URL(dev.url).hostname.split(".")[0]);
const servicio = createClient(dev.url, dev.secret, { auth: { persistSession: false } });
const EMAIL = dev.env.TEST_ADMIN_EMAIL, PASS = dev.env.TEST_ADMIN_PASSWORD;

let fallos = 0;
const ok = (c, m) => { console.log(`${c ? "  OK  " : "  FALLA"} ${m}`); if (!c) fallos++; };

// Ajustes de prueba (se restauran al final): todos los días abiertos y con domicilio
const { data: ajustesOriginales } = await servicio.from("ajustes").select("*").eq("id", 1).single();
const dia = { abre: "00:30", cierra: "23:59" };
await servicio.from("ajustes").update({
  horario: { lunes: dia, martes: dia, miercoles: dia, jueves: dia, viernes: dia, sabado: dia, domingo: dia },
  cerrado: false, domicilio_activo: true, dias_anticipacion: 3, capacidad_por_dia: null, rebanadas_limite_minutos: 60,
}).eq("id", 1);

const srv = await startServer(root, 5340, { api: true });
const B = `http://127.0.0.1:${srv.puerto}`;
const br = await chromium.launch({ executablePath: CHROME });
const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await ctx.route(/google-analytics\.com|analytics\.google\.com|google\.com\/(g|ccm)\/collect|googletagmanager\.com\/(g|td)\//, (r) => r.abort());
await ctx.route(/\/api\/publicar/, (r) => r.fulfill({ status: 202, contentType: "application/json", body: '{"ok":true}' }));
await ctx.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => console.log(`CSP ${e.violatedDirective} ${e.blockedURI}`)));
const p = await ctx.newPage();
const csp = [], errores = [], envios = [];
p.on("console", (m) => { if (m.text().startsWith("CSP ")) csp.push(m.text()); });
p.on("pageerror", (e) => errores.push(e.message));
p.on("request", (r) => { if (/\/api\/(pedido|referencias)/.test(r.url())) envios.push(r.url()); });
const shot = (n) => out && p.screenshot({ path: `${out}/${n}.png` });
const texto = async (sel) => ((await p.locator(sel).textContent({ timeout: 3000 }).catch(() => "")) || "").trim();
const enfocado = () => p.evaluate(() => { const a = document.activeElement; return a ? a.name || a.id : ""; });

try {
  // ================================================================ Sitio: bandeja y formulario de rebanadas
  await p.goto(B + "/", { waitUntil: "load" });
  await p.waitForTimeout(800);
  const mas = p.locator('[data-accion="cantidad-tarjeta"][data-delta="1"]').first();
  for (let i = 0; i < 24; i++) await mas.click();
  const idTarjeta = await mas.getAttribute("data-id");
  ok((await texto(`#qty-val-${idTarjeta}`)) === "20", "tarjeta: la cantidad no pasa de 20");
  await p.locator('[data-accion="agregar-tarjeta"]').first().click();
  await p.locator('[data-accion="agregar-tarjeta"]').first().click(); // ya hay 20: no suma más
  await p.click('.header-actions-group [data-accion="abrir-bandeja"]');
  await p.locator("#btnHacerPedidoCajita").waitFor();
  ok((await texto(".cajita-item-row .qty-val")) === "20", "bandeja: 20 piezas como máximo por rebanada");
  await p.locator('.cajita-item-row [data-accion="cantidad-bandeja"][data-delta="1"]').first().click();
  ok((await texto(".cajita-item-row .qty-val")) === "20", "bandeja: “+” no pasa de 20");
  await p.click("#btnHacerPedidoCajita");
  await p.locator('#pedidoFranjas input[name="franja"]').first().waitFor({ timeout: 15000 });

  // Atributos: maxlength, teclado numérico, etiqueta y contador de notas
  const attr = (sel, a) => p.getAttribute(sel, a);
  ok((await attr('input[name="nombre"]', "maxlength")) === "60", "nombre: maxlength 60");
  ok((await attr('input[name="telefono"]', "inputmode")) === "numeric", "WhatsApp: teclado numérico");
  ok((await attr('textarea[name="direccion"]', "maxlength")) === "200" && (await attr('input[name="colonia"]', "maxlength")) === "60", "dirección 200 y colonia 60");
  ok((await texto('label:has(textarea[name="notas"]) .pedido-etiqueta')).startsWith("Notas"), "rebanadas: el campo se llama “Notas (opcional)”");
  ok((await texto("#pedidoContadorNotas")) === "0/300", "contador de notas visible (0/300)");
  ok((await attr('input[name="correo"]', "type")) === "email" && (await attr('input[name="correo"]', "maxlength")) === "254" && (await attr('input[name="correo"]', "autocomplete")) === "email", "correo: tipo email, maxlength 254 y autocompletar");
  ok((await texto('label:has(input[name="correo"]) .pedido-etiqueta')) === "Correo (opcional)" && /confirmación y el seguimiento/.test(await texto("#pedidoNotaCorreo")), "correo: “Correo (opcional)” con “te mandamos la confirmación y el seguimiento”");

  // No se puede escribir de más; el WhatsApp no acepta letras
  await p.locator('textarea[name="notas"]').pressSequentially("n".repeat(305), { delay: 0 });
  ok((await p.inputValue('textarea[name="notas"]')).length === 300 && (await texto("#pedidoContadorNotas")) === "300/300", "notas: se corta en 300 y el contador lo muestra");
  await p.locator('input[name="telefono"]').pressSequentially("+52 abc 288-12");
  ok((await p.inputValue('input[name="telefono"]')) === "+52  288-12", "WhatsApp: las letras no se escriben");

  // Enviar con datos inválidos: errores junto a cada campo, sin borrar lo escrito y sin llamar al servidor
  await p.click('.pedido-opcion:has-text("A domicilio")');
  await p.fill('textarea[name="direccion"]', "C 1");
  await p.fill('input[name="nombre"]', "Ana 123");
  await p.fill('input[name="correo"]', "ana lopez@correo");
  const antes = envios.length;
  await p.click("#pedidoEnviar", { force: true }); // puede estar apagado (aria-disabled)
  await p.locator("#pedidoError-nombre").waitFor();
  await shot("sitio-errores");
  ok(/solo letras/.test(await texto("#pedidoError-nombre")), "nombre con números: “Usa solo letras…”");
  ok(/10 dígitos/.test(await texto("#pedidoError-telefono")), "WhatsApp incompleto: “deben ser 10 dígitos”");
  ok(/colonia/.test(await texto("#pedidoError-zona_id")), "domicilio sin colonia: “Elige tu colonia…”");
  ok(/completa/.test(await texto("#pedidoError-direccion")), "dirección corta: pide la dirección completa");
  ok(/aviso de privacidad/.test(await texto("#pedidoError-aviso_privacidad")), "sin aviso de privacidad: mensaje junto a la casilla");
  ok(/nombre@ejemplo\.com/.test(await texto("#pedidoError-correo")), "correo inválido: “debe verse como nombre@ejemplo.com”");
  ok((await p.inputValue('input[name="correo"]')) === "ana lopez@correo", "el correo escrito no se borra");
  ok((await enfocado()) === "zona_id", "enfoca el primer campo con error (colonia)");
  ok((await p.inputValue('input[name="nombre"]')) === "Ana 123" && (await p.inputValue('textarea[name="direccion"]')) === "C 1", "lo escrito no se borra");
  ok(!(await p.$eval("#pedidoEnviar", (b) => b.disabled)), "“Enviar pedido” se puede tocar (aria-disabled, no disabled)");
  ok(envios.length === antes, "no se manda nada al servidor mientras haya errores");
  ok((await p.getAttribute('input[name="nombre"]', "aria-describedby")).includes("pedidoError-nombre"), "el error queda asociado al campo (aria-describedby)");

  // Corregir un campo quita solo su error
  await p.fill('input[name="nombre"]', "Ana López");
  ok(await p.locator("#pedidoError-nombre").count() === 0 && await p.locator("#pedidoError-telefono").count() === 1, "al corregir el nombre se quita solo su error");
  await p.fill('input[name="correo"]', "");
  ok(await p.locator("#pedidoError-correo").count() === 0, "correo vacío: es opcional, se quita el error");

  // "Mi colonia no está" sin escribirla; nombre solo con espacios
  await p.selectOption("#pedidoZona", "otra");
  await p.fill('input[name="colonia"]', "   ");
  await p.fill('input[name="nombre"]', "    ");
  await p.click("#pedidoEnviar", { force: true }); // puede estar apagado (aria-disabled)
  await p.locator("#pedidoError-colonia").waitFor();
  ok(/nombre de tu colonia/.test(await texto("#pedidoError-colonia")), "“Mi colonia no está” vacía: pide el nombre de la colonia");
  ok(/Escribe tu nombre/.test(await texto("#pedidoError-nombre")), "nombre solo con espacios: se rechaza");
  ok(envios.length === antes, "sigue sin mandar nada");
  await p.click('.pedido-cerrar');

  // ================================================================ Cotizador: dedicatoria y cambios
  await p.goto(B + "/disenar", { waitUntil: "load" });
  for (let i = 0; i < 40 && !(await p.evaluate(() => document.documentElement.dataset.cdcCalendario === "ok")); i++) await p.waitForTimeout(250);
  ok((await attr("#builderDedicatoria", "maxlength")) === "40" && (await attr("#builderCambios", "maxlength")) === "500", "cotizador: maxlength 40 y 500");
  ok((await texto("#contadorDedicatoria")).startsWith("0/40") && (await texto("#contadorCambios")) === "0/500", "cotizador: contadores visibles");
  await p.locator("#builderCambios").pressSequentially("c".repeat(505), { delay: 0 });
  ok((await p.inputValue("#builderCambios")).length === 500 && (await texto("#contadorCambios")) === "500/500", "cambios: se corta en 500");
  await p.fill("#builderDedicatoria", "Te amo ❤️");
  ok((await texto("#contadorDedicatoria")).startsWith(`${"Te amo ❤️".length}/40`), "el contador de la dedicatoria cuenta lo escrito");
  await p.locator("#btnEnviarPedidoPastel").scrollIntoViewIfNeeded();
  await p.click("#btnEnviarPedidoPastel", { force: true }); // puede estar apagado (aria-disabled)
  await p.locator("#errorDedicatoria:not([hidden])").waitFor();
  await shot("cotizador-dedicatoria");
  ok(/sin emojis/.test(await texto("#errorDedicatoria")), "dedicatoria con emoji: “sin emojis”");
  ok((await enfocado()) === "builderDedicatoria", "enfoca la dedicatoria");
  ok((await p.inputValue("#builderDedicatoria")) === "Te amo ❤️", "la dedicatoria no se borra");
  await p.waitForTimeout(600);
  ok(await p.locator(".pedido-overlay").count() === 0, "con la dedicatoria inválida no se abre el formulario");
  const popups = [];
  ctx.on("page", (x) => popups.push(x));
  await p.click("#btnCotizarPastelWa");
  await p.waitForTimeout(600);
  ok(popups.length === 0, "tampoco abre WhatsApp");
  await p.fill("#builderDedicatoria", "Te amo, Ana!");
  ok(await p.locator("#errorDedicatoria").isHidden(), "al corregirla se quita el error");
  await p.click("#btnEnviarPedidoPastel", { force: true }); // puede estar apagado (aria-disabled)
  await p.locator('#pedidoFranjas input[name="franja"]').first().waitFor({ timeout: 15000 });
  ok((await texto('label:has(textarea[name="notas"]) .pedido-etiqueta')).startsWith("Indicaciones de entrega"), "pastel: “Indicaciones de entrega (opcional)”");
  ok((await attr('textarea[name="notas"]', "placeholder")).startsWith("Ej."), "con un ejemplo en el placeholder");
  await p.click('.pedido-cerrar');

  // ================================================================ Panel: alta de pedido manual
  await p.goto(B + "/admin/", { waitUntil: "domcontentloaded" });
  await p.locator("#form-entrar").waitFor();
  await p.fill('input[name="correo"]', EMAIL);
  await p.fill('input[name="contrasena"]', PASS);
  await p.click('#form-entrar button[type="submit"]');
  await p.locator("#rebanadas-hoy").waitFor({ timeout: 15000 });
  await p.goto(B + "/admin/#/pedidos/nuevo");
  await p.locator("#form-pedido").waitFor();
  ok((await attr('[name="cliente"]', "maxlength")) === "60" && (await attr('[name="telefono"]', "inputmode")) === "numeric", "panel: maxlength 60 y teclado numérico");
  await p.fill('[name="cliente"]', "Cliente 123");
  await p.locator('[name="telefono"]').pressSequentially("28a812");
  ok((await p.inputValue('[name="telefono"]')) === "28812", "panel: el teléfono no acepta letras");
  await p.click('.segmentos label:has-text("A domicilio")');
  await p.fill('[name="direccion"]', "C 1");
  await p.fill('[name="fecha"]', "2030-01-07");
  await p.fill('[name="correo"]', "cliente@");
  await p.click('#form-pedido button[type="submit"]', { force: true }); // apagado (aria-disabled): marca los errores
  await p.locator("#error-cliente").waitFor();
  await shot("panel-errores");
  ok(/solo letras/.test(await texto("#error-cliente")), "panel: nombre con números");
  ok(/10 dígitos/.test(await texto("#error-telefono")), "panel: teléfono incompleto");
  ok(/completa/.test(await texto("#error-direccion")), "panel: dirección corta");
  ok(/nombre@ejemplo\.com/.test(await texto("#error-correo")), "panel: correo inválido");
  ok((await enfocado()) === "cliente", "panel: enfoca el primer error");
  ok((await p.inputValue('[name="cliente"]')) === "Cliente 123", "panel: lo escrito no se borra");

  // Rebanadas: el “+” se detiene en 20 (o en lo que haya en inventario)
  await p.click('.segmentos label:has-text("Rebanadas")');
  // Una rebanada sin inventario contado (tope 20) o, si no hay, la de más piezas
  const ids = await p.locator("#piezas [data-rebanada]").evaluateAll((els) => els.map((e) => e.dataset.rebanada));
  const { data: rebs } = await servicio.from("rebanadas").select("id, stock").in("id", ids);
  const elegida = rebs.sort((a, b) => (b.stock == null ? 999 : b.stock) - (a.stock == null ? 999 : a.stock))[0];
  const fila = p.locator(`#piezas [data-rebanada="${elegida.id}"]`);
  const tope = Math.min(20, elegida.stock == null ? 20 : elegida.stock);
  if (!tope) ok(false, "panel: no hay rebanadas con piezas para probar el tope");
  for (let i = 0; i < tope + 3; i++) await fila.locator('[data-pieza="1"]').click();
  ok(Number(await fila.locator(".cantidad").textContent()) === tope, `panel: el “+” se detiene en ${tope}`);
} catch (e) {
  fallos++;
  console.log("  FALLA (excepción):", e.message.split("\n")[0]);
  await shot("error");
} finally {
  const { id, actualizado_en, ...aj } = ajustesOriginales;
  await servicio.from("ajustes").update(aj).eq("id", 1);
  await br.close();
  srv.close();
}
ok(csp.length === 0, `sin violaciones de CSP${csp.length ? ": " + csp.join(" | ") : ""}`);
ok(errores.length === 0, `sin errores de JS${errores.length ? ": " + errores.join(" | ") : ""}`);
console.log(fallos ? `${fallos} FALLAS` : "TODO OK");
process.exit(fallos ? 1 : 0);
