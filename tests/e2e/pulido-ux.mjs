// Pulido de UX (390 px, SOLO contra Supabase dev). Restaura lo que cambia.
//  1. Aviso de privacidad sin nombres de proveedores.
//  2. "Indicaciones de entrega" del pastel solo con entrega a domicilio (formulario y /api/pedido).
//  3. Calendario: día sin servicio según el horario (sábado cerrado), días sin domicilio, franjas del horario
//     y revalidación en el servidor.
//  4. Botones según el estado del formulario (sitio y panel): aria-disabled, "Completa: …", doble envío y
//     "Tienes cambios sin guardar".
// Uso: node tests/e2e/pulido-ux.mjs <dist>
import fs from "node:fs";
import crypto from "node:crypto";
import { chromium } from "playwright-core";
import { createClient } from "@supabase/supabase-js";
import { startServer, CHROME, exigirDistDev } from "./_comun.mjs";
import { esperar } from "./_esperar.mjs";
import { proyecto } from "../../scripts/lib/entorno.mjs";
import { validarPedido } from "../../src/js/comun/validacion.mjs";

const [root = "dist"] = process.argv.slice(2);
const dev = proyecto("dev");
exigirDistDev(root, new URL(dev.url).hostname.split(".")[0]);
const servicio = createClient(dev.url, dev.secret, { auth: { persistSession: false } });
const EMAIL = dev.env.TEST_ADMIN_EMAIL, PASS = dev.env.TEST_ADMIN_PASSWORD;
let fallos = 0;
const ok = (c, m) => { console.log(`${c ? "  OK  " : "  FALLA"} ${m}`); if (!c) fallos++; };
const hoyMx = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
const mas = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const diaSemana = (iso) => (new Date(iso + "T12:00:00Z").getUTCDay() + 6) % 7; // 0 = lunes
const HOY = hoyMx();

// ---------------------------------------------------------------- Preparación (dev): sábado sin servicio
const SEMANA = { abre: "09:00", cierra: "13:00" }, DOMINGO = { abre: "10:00", cierra: "12:00" };
const HORARIO = { lunes: SEMANA, martes: SEMANA, miercoles: SEMANA, jueves: SEMANA, viernes: SEMANA, sabado: null, domingo: DOMINGO };
const FRANJAS = (iso) => (diaSemana(iso) === 6 ? ["10:00-12:00"] : diaSemana(iso) === 5 ? [] : ["09:00-11:00", "11:00-13:00"]);
const { data: ajOrig } = await servicio.from("ajustes").select("*").eq("id", 1).single();
const { data: privOrig } = await servicio.from("ajustes_privados").select("datos_anticipo").eq("id", 1).single();
await servicio.from("ajustes").update({ horario: HORARIO, cerrado: false, cerrado_hasta: null, domicilio_activo: true, dias_anticipacion: 3, capacidad_por_dia: null }).eq("id", 1);
let sabado = mas(HOY, 3);
while (diaSemana(sabado) !== 5) sabado = mas(sabado, 1);
// Día sin domicilio: el primer día con servicio después de la anticipación que no tenga ya un bloqueo
const { data: bloqueos } = await servicio.from("fechas_bloqueadas").select("fecha");
const ocupadas = new Set((bloqueos || []).map((b) => b.fecha));
let sinDom = mas(HOY, 4);
while (diaSemana(sinDom) === 5 || ocupadas.has(sinDom)) sinDom = mas(sinDom, 1);
await servicio.from("fechas_bloqueadas").insert({ fecha: sinDom, tipo: "sin_domicilio", motivo: "Prueba pulido" });
const { data: zonas } = await servicio.from("zonas_entrega").select("id").eq("activa", true).limit(1);

const srv = await startServer(root, 5340, { api: true });
const B = `http://127.0.0.1:${srv.puerto}`;
const br = await chromium.launch({ executablePath: CHROME });
const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await ctx.route(/google-analytics\.com|analytics\.google\.com|google\.com\/(g|ccm)\/collect|googletagmanager\.com\/(g|td)\/|_vercel/, (r) => r.abort());
const p = await ctx.newPage();
const errores = [];
p.on("pageerror", (e) => errores.push(e.message));
p.on("dialog", (d) => d.accept());
const attr = (sel, a) => p.getAttribute(sel, a);
const texto = async (sel) => ((await p.textContent(sel)) || "").trim();
const enfocado = () => p.evaluate(() => document.activeElement && (document.activeElement.name || document.activeElement.id));

async function abrirCotizador() {
  await p.goto(B + "/disenar", { waitUntil: "load" });
  await esperar(p, () => document.documentElement.dataset.cdcCalendario === "ok");
}
async function irAlDia(iso) {
  for (let i = 0; i < 3 && !(await p.locator(`[data-fecha="${iso}"]`).count()); i++) await p.click('[data-cal="siguiente"]');
  return p.locator(`[data-fecha="${iso}"]`);
}
async function esperarTurnstile() {
  for (let i = 0; i < 60; i++) {
    if (await p.locator('#pedidoTurnstile input[name="cf-turnstile-response"]').evaluateAll((els) => els.some((e) => e.value)).catch(() => false)) return true;
    await p.waitForTimeout(500);
  }
  return false;
}

try {
  // ================================================================ 1. Aviso de privacidad
  await p.goto(B + "/aviso-de-privacidad", { waitUntil: "load" });
  const aviso = await texto(".aviso-texto");
  ok(!/supabase|vercel|cloudflare|resend|google|turnstile/i.test(aviso), "aviso: sin nombres de proveedores");
  ok(["alojamiento web y base de datos", "envío de correos", "protección contra spam", "medición de visitas", "fuera de méxico"].every((t) => aviso.toLowerCase().includes(t)),
    "aviso: proveedores por categoría, con finalidad y servidores fuera de México");
  ok(fs.readFileSync("src/pages/aviso-de-privacidad.html", "utf8").includes("TODO-CONTADOR"), "aviso: se mantiene el TODO de revisión con el contador");

  // ================================================================ 3. Calendario: sábado sin servicio
  await abrirCotizador();
  const sab = await irAlDia(sabado);
  ok((await sab.getAttribute("aria-disabled")) === "true" && (await sab.getAttribute("class")).includes("no-disponible"), `calendario: el sábado ${sabado} se ve “No disponible”`);
  ok((await sab.getAttribute("aria-label")).includes("no abrimos los sábados"), "calendario: el lector de pantalla oye el motivo");
  await sab.click({ force: true }); // aria-disabled: el cliente sí puede tocarlo
  ok((await p.evaluate(() => document.querySelector(".cdc-cal-dia.elegido")?.dataset.fecha)) !== sabado, "calendario: el sábado no se puede elegir");
  ok(await p.isVisible('.cdc-cal-leyenda .muestra.no-disponible'), "calendario: leyenda “No disponible”");
  // Día sin domicilio: se puede elegir, pero solo ofrece “Recoger”
  const sd = await irAlDia(sinDom);
  ok((await sd.getAttribute("aria-disabled")) !== "true", `calendario: el día sin domicilio (${sinDom}) sí se puede elegir`);
  await sd.click();
  await p.locator("#btnEnviarPedidoPastel").scrollIntoViewIfNeeded();
  await p.click("#btnEnviarPedidoPastel");
  await p.locator('#pedidoFranjas input[name="franja"]').first().waitFor({ timeout: 15000 });
  ok(await p.locator('input[name="entrega"][value="domicilio"]').isDisabled(), "formulario: día sin domicilio solo ofrece “Paso a recogerlo”");
  const franjas = await p.$$eval('#pedidoFranjas input[name="franja"]', (xs) => xs.map((x) => x.value));
  ok(JSON.stringify(franjas) === JSON.stringify(FRANJAS(sinDom)), `formulario: franjas dentro del horario de ese día (${franjas.join(", ")})`);
  await p.click(".pedido-cerrar");

  // Servidor: mismas reglas (sábado cerrado, franja fuera del horario, domicilio en día sin domicilio)
  const base = { nombre: "Prueba Pulido", telefono: "2881234567", aviso_privacidad: true, tipo: "pastel", entrega: "recoger", cotizacion: { resumen: "Prueba pulido" } };
  const rpc = (p) => servicio.rpc("crear_pedido_web", { p, p_ip_hash: `prueba-${crypto.randomUUID()}`, p_telefono_hash: `prueba-${crypto.randomUUID()}` });
  const r1 = await rpc({ ...base, fecha: sabado, franja: "10:00-12:00" });
  ok(r1.error && r1.error.message === "dia_cerrado", `servidor: rechaza el sábado sin servicio (${r1.error && r1.error.message})`);
  const lunes = (() => { let d = mas(HOY, 3); while (diaSemana(d) !== 0 || d === sinDom) d = mas(d, 1); return d; })();
  const r2 = await rpc({ ...base, fecha: lunes, franja: "15:00-17:00" });
  ok(r2.error && r2.error.message === "franja_invalida", `servidor: rechaza una franja fuera del horario (${r2.error && r2.error.message})`);
  const r3 = await rpc({ ...base, fecha: sinDom, franja: FRANJAS(sinDom)[0], entrega: "domicilio", direccion: "Calle de prueba 10", colonia: "Centro", zona_id: "otra" });
  ok(r3.error && r3.error.message === "sin_domicilio", `servidor: rechaza domicilio en día sin domicilio (${r3.error && r3.error.message})`);
  const ev = await servicio.rpc("evaluar_fecha", { p_tipo: "pastel", p_fecha: sabado });
  ok(ev.data && ev.data.permitido === false && ev.data.motivo === "dia_cerrado", "servidor: evaluar_fecha marca el sábado como cerrado");

  // ================================================================ WhatsApp: mensajes sin etiqueta de origen (solo GA4)
  const conEtiqueta = [];
  const recorrer = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const ruta = `${dir}/${e.name}`;
      if (e.isDirectory()) recorrer(ruta);
      else if (/\.(html|js)$/.test(e.name) && /v[ií]a web|v%C3%ADa%20web/i.test(fs.readFileSync(ruta, "utf8"))) conEtiqueta.push(ruta);
    }
  };
  recorrer(root);
  ok(conEtiqueta.length === 0, `WhatsApp: ningún mensaje lleva “(vía web - …)” ${conEtiqueta.slice(0, 3).join(" ")}`);
  await abrirCotizador();
  const msjCotizador = decodeURIComponent((await attr("#btnCotizarPastelWa", "href")).split("text=")[1]);
  ok(msjCotizador.startsWith("¡Hola, Corazón de Coco! Me gustaría cotizar") && !/vía web/.test(msjCotizador), "WhatsApp: el mensaje del cotizador empieza con un saludo cordial");
  const flotante = p.locator(".whatsapp-float");
  ok(decodeURIComponent((await flotante.getAttribute("href")).split("text=")[1]) === "¡Hola! Me gustaría más información sobre sus pasteles y postres.", "WhatsApp: botón flotante con mensaje natural");
  ok((await flotante.getAttribute("data-wa-origen")) === "flotante", "WhatsApp: el origen queda solo para GA4 (data-wa-origen)");

  // ================================================================ 4. Cotizador: “Enviar pedido” según el estado
  const btnPastel = "#btnEnviarPedidoPastel";
  ok((await attr(btnPastel, "aria-disabled")) === null && await p.locator("#pastelFaltan").isHidden(), "cotizador: con fecha disponible, “Enviar pedido” activo");
  await p.fill("#builderDedicatoria", "Feliz día 🎂");
  ok((await attr(btnPastel, "aria-disabled")) === "true" && (await texto("#pastelFaltan")).startsWith("Completa:") && (await texto("#pastelFaltan")).includes("dedicatoria"),
    `cotizador: dedicatoria con emoji lo desactiva (“${await texto("#pastelFaltan")}”)`);
  await p.click(btnPastel, { force: true });
  ok((await enfocado()) === "builderDedicatoria", "cotizador: tocarlo desactivado enfoca la dedicatoria");
  await p.fill("#builderDedicatoria", "Feliz día");
  ok((await attr(btnPastel, "aria-disabled")) === null, "cotizador: al corregir se vuelve a activar");

  // ================================================================ 2 y 4. Formulario de pedido (pastel)
  await p.click(btnPastel);
  await p.locator('#pedidoFranjas input[name="franja"]').first().waitFor({ timeout: 15000 });
  const notas = 'textarea[name="notas"]';
  ok(await p.locator("#pedidoCampoNotas").isHidden(), "indicaciones: ocultas con “Paso a recogerlo”");
  await p.click('.pedido-opcion:has-text("A domicilio")');
  ok(await p.locator("#pedidoCampoNotas").isVisible(), "indicaciones: aparecen con “A domicilio”");
  await p.fill(notas, "Portón blanco");
  await p.click('.pedido-opcion:has-text("Paso a recogerlo")');
  ok(await p.locator("#pedidoCampoNotas").isHidden() && (await p.inputValue(notas)) === "" && (await texto("#pedidoContadorNotas")) === "0/300",
    "indicaciones: al volver a “Paso a recogerlo” se ocultan y se borran");

  const enviar = "#pedidoEnviar";
  ok((await attr(enviar, "aria-disabled")) === "true" && !(await p.$eval(enviar, (b) => b.disabled)), "formulario: “Enviar pedido” apagado con aria-disabled (no disabled)");
  const faltan = await texto("#pedidoFaltan");
  ok(/^Completa: /.test(faltan) && ["tu nombre", "tu WhatsApp", "aceptar el aviso de privacidad"].every((t) => faltan.includes(t)), `formulario: “${faltan}”`);
  await p.click(enviar, { force: true });
  ok((await enfocado()) === "nombre", "formulario: tocarlo apagado enfoca el primer campo pendiente (nombre)");
  await p.fill('input[name="nombre"]', "Ana Prueba");
  ok(!(await texto("#pedidoFaltan")).includes("tu nombre"), "formulario: “Completa” se actualiza al escribir");
  await p.fill('input[name="telefono"]', "2881234567");
  await p.check('input[name="aviso_privacidad"]');
  ok(await esperarTurnstile(), "formulario: verificación de seguridad lista (clave de prueba)");
  await esperar(p, () => !document.querySelector("#pedidoEnviar").hasAttribute("aria-disabled"));
  ok(await p.locator("#pedidoFaltan").isHidden(), "formulario: completo, “Enviar pedido” activo y sin “Completa”");

  // Servidor: indicaciones solo con domicilio (se ignoran al recoger, se validan a domicilio)
  const largo = "x".repeat(400);
  const enRecoger = validarPedido({ ...base, fecha: lunes, franja: "09:00-11:00", notas: largo });
  ok(!enRecoger.errores.notas && enRecoger.datos.notas === undefined, "reglas: pastel para recoger no valida ni guarda indicaciones");
  ok(validarPedido({ ...base, fecha: lunes, franja: "09:00-11:00", entrega: "domicilio", zona_id: "otra", colonia: "Centro", direccion: "Calle de prueba 10", notas: largo }).errores.notas,
    "reglas: a domicilio sí se validan");
  const api = (cuerpo) => p.evaluate((c) => fetch("/api/pedido", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(c) }).then((r) => r.json()), cuerpo);
  const a1 = await api({ ...base, fecha: lunes, franja: "09:00-11:00", notas: largo });
  ok(a1.campo !== "notas" && a1.codigo === "verificacion", `/api/pedido: recoger con indicaciones largas no falla por ellas (${a1.codigo})`);
  const a2 = await api({ ...base, fecha: lunes, franja: "09:00-11:00", entrega: "domicilio", zona_id: "otra", colonia: "Centro", direccion: "Calle de prueba 10", notas: largo });
  ok(a2.campo === "notas", `/api/pedido: a domicilio las valida (${a2.campo})`);

  // Doble envío: un solo POST, con spinner mientras envía (respuesta simulada: no se crea nada)
  let posts = 0;
  await p.route("**/api/pedido", async (r) => {
    posts++;
    await new Promise((x) => setTimeout(x, 1200));
    await r.fulfill({ json: { ok: true, folio: "CC-PRUEBA", token: "t", seguimiento: "/pedido/t", fotos: 0 } });
  });
  await p.evaluate(() => { const b = document.querySelector("#pedidoEnviar"); b.click(); b.click(); });
  ok((await attr(enviar, "aria-busy")) === "true" && await p.locator(`${enviar} .cdc-spinner`).isVisible() && await p.locator(enviar).isDisabled(), "formulario: mientras envía, spinner y botón bloqueado");
  await p.locator(".pedido-folio").waitFor({ timeout: 10000 });
  ok(posts === 1, `formulario: doble toque = un solo envío (${posts})`);
  await p.unroute("**/api/pedido");
  await p.click('.pedido-confirmacion [data-accion-pedido="cerrar"]');

  // ================================================================ 4. Panel
  await p.goto(B + "/admin/", { waitUntil: "domcontentloaded" });
  await p.locator("#form-entrar").waitFor();
  const entrar = '#form-entrar button[type="submit"]';
  await p.fill('input[name="correo"]', "");
  ok((await attr(entrar, "aria-disabled")) === "true", "panel: “Entrar” apagado sin correo ni contraseña");
  await p.fill('input[name="correo"]', EMAIL);
  await p.fill('input[name="contrasena"]', PASS);
  ok((await attr(entrar, "aria-disabled")) === null, "panel: “Entrar” activo con los dos campos");
  await p.click(entrar);
  await p.locator("#rebanadas-hoy").waitFor({ timeout: 15000 });

  // Rebanada: Guardar solo con cambios válidos; aviso al salir con cambios
  const { data: rebs } = await servicio.from("rebanadas").select("id, nombre").not("foto", "is", null).limit(1);
  await p.goto(`${B}/admin/#/rebanadas/${rebs[0].id}`);
  await p.locator("#form-rebanada").waitFor();
  const guardar = '#form-rebanada button[type="submit"]';
  ok((await attr(guardar, "aria-disabled")) === "true", "panel: “Guardar” apagado sin cambios");
  await p.fill('#form-rebanada [name="nombre"]', "");
  ok((await attr(guardar, "aria-disabled")) === "true", "panel: con cambios pero inválido sigue apagado");
  await p.click(guardar, { force: true });
  ok((await enfocado()) === "nombre" && await p.locator("#error-nombre").isVisible(), "panel: tocarlo apagado marca y enfoca el campo pendiente");
  await p.fill('#form-rebanada [name="nombre"]', rebs[0].nombre);
  ok((await attr(guardar, "aria-disabled")) === "true", "panel: al regresar al valor guardado no hay cambios (apagado)");
  await p.fill('#form-rebanada [name="etiqueta"]', "Prueba");
  ok((await attr(guardar, "aria-disabled")) === null, "panel: con cambios válidos, “Guardar” activo");
  await p.click('.nav a[data-seccion="hoy"]');
  await p.locator('.hoja h2:has-text("Tienes cambios sin guardar")').waitFor();
  ok(true, "panel: al cambiar de sección pregunta “Tienes cambios sin guardar”");
  await p.click('.hoja [data-r="no"]');
  ok(await p.locator("#form-rebanada").isVisible() && (await p.evaluate(() => location.hash)).includes(rebs[0].id), "panel: “Seguir editando” se queda en el formulario");
  await p.click('.nav a[data-seccion="hoy"]');
  await p.click('.hoja [data-r="si"]');
  await p.locator("#rebanadas-hoy").waitFor({ timeout: 15000 });
  ok(true, "panel: “Salir sin guardar” cambia de sección");
  ok((await servicio.from("rebanadas").select("etiqueta").eq("id", rebs[0].id).single()).data.etiqueta !== "Prueba", "panel: no se guardó nada al salir");

  // Mensajes: guardar una vez (doble toque = un envío) y vuelve a apagarse
  await p.goto(`${B}/admin/#/mensajes`);
  await p.locator("#form-mensajes").waitFor();
  const gMsj = '#form-mensajes button[type="submit"]';
  ok((await attr(gMsj, "aria-disabled")) === "true", "panel mensajes: “Guardar” apagado al abrir");
  await p.fill('#form-mensajes [name="datos_anticipo"]', "BANCO PRUEBA PULIDO 0000");
  let patches = 0;
  p.on("request", (r) => { if (r.method() === "PATCH" && r.url().includes("/ajustes_privados")) patches++; });
  await p.evaluate(() => { const b = document.querySelector('#form-mensajes button[type="submit"]'); b.click(); b.click(); });
  await p.locator(".toast", { hasText: "Mensajes guardados" }).waitFor({ timeout: 10000 });
  ok(patches === 1, `panel mensajes: doble toque = un solo guardado (${patches})`);
  ok((await attr(gMsj, "aria-disabled")) === "true", "panel mensajes: tras guardar, “Guardar” vuelve a apagarse");
  await p.click('.nav a[data-seccion="hoy"]');
  await p.locator("#rebanadas-hoy").waitFor({ timeout: 15000 });
  ok(await p.locator(".hoja").count() === 0, "panel: sin cambios pendientes no pregunta al salir");

  ok(errores.length === 0, `sin errores de JS ${errores.join(" | ")}`);
} catch (e) {
  ok(false, `error inesperado: ${e.message}`);
} finally {
  await servicio.from("ajustes").update({ horario: ajOrig.horario, cerrado: ajOrig.cerrado, cerrado_hasta: ajOrig.cerrado_hasta, domicilio_activo: ajOrig.domicilio_activo, dias_anticipacion: ajOrig.dias_anticipacion, capacidad_por_dia: ajOrig.capacidad_por_dia }).eq("id", 1);
  await servicio.from("ajustes_privados").update({ datos_anticipo: privOrig.datos_anticipo }).eq("id", 1);
  await servicio.from("fechas_bloqueadas").delete().eq("fecha", sinDom).eq("tipo", "sin_domicilio");
  await br.close();
  srv.close();
}
console.log(fallos ? `${fallos} FALLA(S)` : "TODO OK");
process.exit(fallos ? 1 : 0);
