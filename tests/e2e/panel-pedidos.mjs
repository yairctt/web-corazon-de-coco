// Panel: pedidos nuevos, estados con mensajes de WhatsApp, inventario − / +, pedido manual con rebanadas,
// zonas, mensajes y ajustes de entrega. A 390 px, SOLO contra Supabase dev. Limpia y restaura lo que cambia.
// Uso: node tests/e2e/panel-pedidos.mjs <dist> [capturas]
import fs from "node:fs";
import crypto from "node:crypto";
import { chromium } from "playwright-core";
import { createClient } from "@supabase/supabase-js";
import { startServer, CHROME, exigirDistDev } from "./_comun.mjs";
import { proyecto } from "../../scripts/lib/entorno.mjs";

const [root = "dist", out] = process.argv.slice(2);
if (out) fs.mkdirSync(out, { recursive: true });
const dev = proyecto("dev");
exigirDistDev(root, new URL(dev.url).hostname.split(".")[0]);
const servicio = createClient(dev.url, dev.secret, { auth: { persistSession: false } });
const MARCA = `Prueba Pedidos ${crypto.randomUUID().slice(0, 6).replace(/\d/g, (d) => "ghijklmnop"[d])}`; // solo letras: es un nombre válido
const DATOS_PAGO = "BANCO DE PRUEBA 0000";
const tel = () => `288${crypto.randomInt(1000000, 9999999)}`;
const hoyMx = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
const mas = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
let fallos = 0;
const ok = (c, m) => { console.log(`${c ? "  OK  " : "  FALLA"} ${m}`); if (!c) fallos++; };

// ---------------------------------------------------------------- Preparación (dev)
const { data: ajOrig } = await servicio.from("ajustes").select("*").eq("id", 1).single();
const { data: privOrig } = await servicio.from("ajustes_privados").select("*").eq("id", 1).single();
const dia = { abre: "00:30", cierra: "23:59" };
await servicio.from("ajustes").update({
  horario: { lunes: dia, martes: dia, miercoles: dia, jueves: dia, viernes: dia, sabado: dia, domingo: dia },
  cerrado: false, domicilio_activo: true, dias_anticipacion: 3, capacidad_por_dia: null, anticipo_porcentaje: 50, rebanadas_limite_minutos: 60,
}).eq("id", 1);
await servicio.from("ajustes_privados").update({ datos_anticipo: DATOS_PAGO, plantillas_whatsapp: {} }).eq("id", 1);
const { data: reb } = await servicio.from("rebanadas").insert({ nombre: `${MARCA} Rebanada`, precio: 50, stock: 6, publicada: true, disponible: true, orden: -100 }).select().single();
const stock = async () => (await servicio.from("rebanadas").select("stock, nivel").eq("id", reb.id).single()).data;
const crear = async (p) => {
  const r = await servicio.rpc("crear_pedido_web", { p: { nombre: `${MARCA} ${p.quien}`, telefono: tel(), entrega: "recoger", aviso_privacidad: true, ...p }, p_ip_hash: `prueba-${crypto.randomUUID()}`, p_telefono_hash: `prueba-${crypto.randomUUID()}` });
  if (r.error) throw new Error(`no se pudo crear el pedido de prueba: ${r.error.message}`);
  return r.data;
};
const manana = mas(hoyMx(), 1), enTres = mas(hoyMx(), 4), enDiez = mas(hoyMx(), 10);
const franja = async (tipo, fecha) => (await servicio.rpc("evaluar_fecha", { p_tipo: tipo, p_fecha: fecha })).data.franjas[0];
const pR = await crear({ quien: "Rebanadas", tipo: "rebanadas", fecha: manana, franja: await franja("rebanadas", manana), items: [{ clave: reb.clave, cantidad: 2 }] });
const pP = await crear({ quien: "Pastel", tipo: "pastel", fecha: enTres, franja: await franja("pastel", enTres), cotizacion: { resumen: `${MARCA} Pastel Grande de fresa`, tamano: "Grande" }, precio_referencia: 700 });
const pX = await crear({ quien: "Rechazo", tipo: "rebanadas", fecha: manana, franja: await franja("rebanadas", manana), items: [{ clave: reb.clave, cantidad: 1 }] });
ok((await stock()).stock === 3, "preparación: 3 pedidos web en dev (el inventario bajó de 6 a 3)");

const srv = await startServer(root, 5330);
const B = `http://127.0.0.1:${srv.puerto}`;
const br = await chromium.launch({ executablePath: CHROME });
const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await ctx.route(/google-analytics\.com|analytics\.google\.com|google\.com\/(g|ccm)\/collect|googletagmanager\.com\/(g|td)\//, (r) => r.abort());
await ctx.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => console.log(`CSP ${e.violatedDirective} ${e.blockedURI}`)));
const p = await ctx.newPage();
const csp = [], errores = [];
p.on("console", (m) => { if (m.text().startsWith("CSP ")) csp.push(m.text()); });
p.on("pageerror", (e) => errores.push(e.message));
const shot = (n) => out && p.screenshot({ path: `${out}/${n}.png`, fullPage: true });
const toastCon = (t) => p.locator(".toast", { hasText: t }).first().waitFor({ timeout: 10000 });
const estadoDe = async (folio) => (await servicio.from("pedidos").select("*").eq("folio", folio).single()).data;

try {
  // ---------------------------------------------------------------- Entrar y Hoy
  await p.goto(`${B}/admin/`);
  await p.fill('input[name="correo"]', dev.env.TEST_ADMIN_EMAIL);
  await p.fill('input[name="contrasena"]', dev.env.TEST_ADMIN_PASSWORD);
  await p.click('#form-entrar button[type="submit"]');
  await p.locator("#nuevos:not([hidden]) .pedido").first().waitFor({ timeout: 20000 });
  const tarjetas = await p.locator("#lista-nuevos .pedido").allTextContents();
  ok([pR.folio, pP.folio, pX.folio].every((f) => tarjetas.some((t) => t.includes(f))), "Hoy: la bandeja muestra los 3 pedidos nuevos con su folio");
  await p.locator('.nav a[data-seccion="hoy"] .insignia').waitFor({ timeout: 10000 });
  ok(Number(await p.textContent('.nav a[data-seccion="hoy"] .insignia')) >= 3, "menú: insignia con el número de pedidos nuevos");
  await p.waitForTimeout(800);
  ok(!!(await estadoDe(pR.folio)).visto_en, "al verlos, quedan marcados como vistos (para el recordatorio)");
  await shot("01-hoy-nuevos");

  // ---------------------------------------------------------------- Aceptar rebanadas
  await p.locator(`#lista-nuevos .pedido:has-text("${pR.folio}") [data-flujo="confirmado"]`).click();
  await p.locator(".hoja textarea[name=mensaje]").waitFor();
  const msgR = await p.inputValue(".hoja textarea[name=mensaje]");
  ok(msgR.includes(pR.folio) && msgR.includes("Confirmamos") && msgR.includes("/pedido/"), "Aceptar: mensaje con folio y enlace de seguimiento");
  await shot("02-aceptar");
  await p.click('.hoja button[type="submit"]');
  await p.locator('.hoja [data-r="wa"]').waitFor();
  const waR = decodeURIComponent(await p.getAttribute('.hoja [data-r="wa"]', "href"));
  ok(/^https:\/\/wa\.me\/52288\d{7}\?text=/.test(waR) && waR.includes(pR.folio), "luego: botón “Enviar por WhatsApp” al número del cliente");
  await p.click('.hoja [data-r="cerrar"]');
  ok((await estadoDe(pR.folio)).estado === "confirmado", "rebanadas: Nuevo → Confirmado");

  // ---------------------------------------------------------------- Aceptar pastel (total y anticipo)
  await p.locator(`#lista-nuevos .pedido:has-text("${pP.folio}") [data-flujo="esperando_anticipo"]`).waitFor();
  await p.locator(`#lista-nuevos .pedido:has-text("${pP.folio}") [data-flujo="esperando_anticipo"]`).click();
  await p.locator('.hoja input[name="total"]').waitFor();
  ok((await p.inputValue('.hoja input[name="total"]')) === "700", "pastel: el total empieza con el precio “desde”");
  await p.fill('.hoja input[name="total"]', "900");
  ok((await p.textContent("#calcAnticipo")).includes("450"), "calcula el anticipo (50 %)");
  const msgP = await p.inputValue(".hoja textarea[name=mensaje]");
  ok(msgP.includes("$900") && msgP.includes("$450") && msgP.includes(DATOS_PAGO), "mensaje con total, anticipo y datos para el pago");
  await p.click('.hoja button[type="submit"]');
  await p.locator('.hoja [data-r="wa"]').waitFor();
  await p.click('.hoja [data-r="cerrar"]');
  let est = await estadoDe(pP.folio);
  ok(est.estado === "esperando_anticipo" && Number(est.total) === 900, "pastel: Nuevo → Esperando anticipo, total $900");

  // Anticipo recibido desde el detalle del pedido
  await p.goto(`${B}/admin/#/pedidos/${est.id}`);
  await p.locator('[data-flujo="confirmado"]').waitFor();
  ok((await p.locator(".detalles-cotizacion").textContent()).includes("Grande"), "detalle: muestra lo que eligió en el cotizador");
  await shot("03-detalle-pastel");
  await p.click('[data-flujo="confirmado"]');
  await p.locator('.hoja input[name="anticipo"]').waitFor();
  ok((await p.inputValue('.hoja input[name="anticipo"]')) === "450", "anticipo sugerido $450");
  await p.click('.hoja button[type="submit"]');
  await p.locator('.hoja [data-r="wa"]').waitFor();
  await p.click('.hoja [data-r="cerrar"]');
  est = await estadoDe(pP.folio);
  ok(est.estado === "confirmado" && Number(est.anticipo) === 450, "pastel: Esperando anticipo → Confirmado con anticipo $450");

  // ---------------------------------------------------------------- No aceptar (devuelve el inventario)
  const antesRechazo = (await stock()).stock;
  await p.goto(`${B}/admin/#/pedidos?filtro=nuevos`);
  await p.locator(`.pedido:has-text("${pX.folio}") [data-flujo="rechazado"]`).click();
  await p.fill('.hoja input[name="motivo"]', "se nos acabaron");
  ok((await p.inputValue(".hoja textarea[name=mensaje]")).includes("(se nos acabaron)"), "No aceptar: el motivo va en el mensaje");
  await p.click('.hoja button[type="submit"]');
  await p.locator('.hoja [data-r="wa"]').waitFor();
  await p.click('.hoja [data-r="cerrar"]');
  est = await estadoDe(pX.folio);
  ok(est.estado === "rechazado" && est.motivo_rechazo === "se nos acabaron", "Nuevo → Rechazado con motivo");
  ok((await stock()).stock === antesRechazo + 1, "al no aceptarlo, la pieza vuelve al inventario");

  // ---------------------------------------------------------------- Inventario − / + en Hoy
  await p.goto(`${B}/admin/#/hoy`);
  const fila = p.locator(`[data-fila="${reb.id}"]`);
  await fila.waitFor();
  const s0 = (await stock()).stock;
  await fila.locator('[data-stock="-1"]').click();
  await p.locator(`[data-fila="${reb.id}"] [data-fijar]:has-text("${s0 - 1} pz")`).waitFor({ timeout: 10000 });
  ok((await stock()).stock === s0 - 1, `− (venta en tienda): ${s0} → ${s0 - 1}`);
  const { data: mov } = await servicio.from("movimientos_inventario").select("motivo").eq("rebanada_id", reb.id).order("creado_en", { ascending: false }).limit(1);
  ok(mov[0].motivo === "venta_tienda", "queda registrado como venta en tienda");
  await p.locator(`[data-fila="${reb.id}"] [data-fijar]`).click();
  await p.fill('.hoja input[name="cantidad"]', "2");
  await p.click('.hoja button[type="submit"]');
  await toastCon("2 piezas");
  await p.waitForTimeout(500);
  ok((await stock()).nivel === "ultimas" && (await p.textContent(`#estado-${reb.id}`)).includes("Últimas"), "fijar 2 piezas → “¡Últimas piezas!”");
  await shot("04-inventario");
  await p.locator(`[data-fila="${reb.id}"] [data-stock="1"]`).click();
  await p.waitForTimeout(800);
  ok((await stock()).stock === 3, "+ suma una pieza");
  // "En el menú hoy": apagada, la rebanada no aparece en el sitio aunque tenga piezas
  const publico = createClient(dev.url, dev.publishable, { auth: { persistSession: false } });
  const visible = async () => ((await publico.from("rebanadas").select("id").eq("id", reb.id)).data || []).length === 1;
  ok(await visible(), "en el menú: el público la ve");
  await fila.locator(".interruptor").click();
  await toastCon("fuera del menú");
  await p.waitForTimeout(400);
  ok((await p.textContent(`#estado-${reb.id}`)).includes("Fuera del menú") && !(await visible()), "interruptor apagado: “Fuera del menú” y el público ya no la ve");
  await p.locator(`[data-fila="${reb.id}"] .interruptor`).click();
  await toastCon("en el menú");
  ok(await visible(), "de vuelta en el menú");

  // ---------------------------------------------------------------- Pedido manual con rebanadas (descuenta)
  const sManual = (await stock()).stock;
  await p.goto(`${B}/admin/#/pedidos/nuevo?fecha=${manana}`);
  await p.locator("#form-pedido").waitFor();
  await p.click('.segmentos label:has-text("Rebanadas")');
  const filaPieza = p.locator(`#piezas [data-rebanada="${reb.id}"]`);
  await filaPieza.locator('[data-pieza="1"]').click();
  await filaPieza.locator('[data-pieza="1"]').click();
  ok((await p.textContent("#suma-piezas")).includes("$100"), "pedido manual: suma de las rebanadas");
  await p.fill('[name="cliente"]', `${MARCA} Mostrador`);
  await shot("05-pedido-manual");
  // A domicilio sin dirección: no se guarda y marca la dirección
  await p.click('#form-pedido label:has-text("A domicilio")');
  await p.click('#form-pedido button[type="submit"]', { force: true });
  ok(await p.locator('#form-pedido [name="direccion"][aria-invalid="true"]').count() === 1, "pedido manual a domicilio: la dirección es obligatoria");
  await p.fill('#form-pedido [name="direccion"]', "Calle Hidalgo 12, casa azul");
  await p.fill('#form-pedido [name="notas"]', "<b>Pagó</b> en efectivo\n\n\n\n  Llamar  antes ");
  await p.click('#form-pedido button[type="submit"]');
  await toastCon("Pedido agregado");
  const { data: man } = await servicio.from("pedidos").select("tipo, total, origen, direccion, notas, pedido_items(cantidad)").eq("cliente", `${MARCA} Mostrador`).single();
  ok(man.direccion === "Calle Hidalgo 12, casa azul" && man.notas === "Pagó en efectivo\n\nLlamar antes", `notas internas limpias con el módulo compartido (${JSON.stringify(man.notas)})`);
  ok(man.tipo === "rebanadas" && Number(man.total) === 100 && man.pedido_items[0].cantidad === 2 && man.origen === "panel", "pedido manual guardado con sus 2 rebanadas y total $100");
  ok((await stock()).stock === sManual - 2, "las rebanadas del pedido manual se descuentan del inventario");

  // ---------------------------------------------------------------- Zonas de entrega
  await p.goto(`${B}/admin/#/zonas`);
  await p.locator('[data-accion="nueva"]').click();
  await p.fill('.hoja input[name="nombre"]', `${MARCA} Centro`);
  await p.fill('.hoja input[name="costo"]', "35");
  await p.click('.hoja button[type="submit"]');
  await toastCon("Colonia agregada");
  let { data: z } = await servicio.from("zonas_entrega").select("*").eq("nombre", `${MARCA} Centro`).single();
  ok(z && Number(z.costo) === 35 && z.activa, "zonas: agregar colonia con costo");
  await p.locator(`[data-activa="${z.id}"]`).locator("xpath=..").click();
  await toastCon("oculta");
  ok((await servicio.from("zonas_entrega").select("activa").eq("id", z.id).single()).data.activa === false, "zonas: apagarla la oculta del sitio");
  await shot("06-zonas");

  // ---------------------------------------------------------------- Mensajes y pagos
  await p.goto(`${B}/admin/#/mensajes`);
  await p.locator('textarea[name="p_confirmacion"]').waitFor();
  await p.fill('textarea[name="p_confirmacion"]', "Hola {nombre}, tu pedido {folio} está confirmado. PRUEBA-MSG");
  await p.click('#form-mensajes button[type="submit"]');
  await toastCon("Mensajes guardados");
  const { data: priv } = await servicio.from("ajustes_privados").select("plantillas_whatsapp, datos_anticipo").eq("id", 1).single();
  ok(priv.plantillas_whatsapp.confirmacion.includes("PRUEBA-MSG") && Object.keys(priv.plantillas_whatsapp).length === 1 && priv.datos_anticipo === DATOS_PAGO, "mensajes: solo se guarda el que cambió; datos de pago intactos");

  // ---------------------------------------------------------------- Ajustes: domicilio y anticipo
  await p.goto(`${B}/admin/#/ajustes`);
  await p.locator("#pedidos-web").waitFor();
  await p.locator('#pedidos-web input[name="domicilio_activo"]').locator("xpath=..").click();
  await p.fill('input[name="anticipo_porcentaje"]', "40");
  await p.locator('#rebanadas-sitio input[name="ocultar_rebanadas_agotadas"]').locator("xpath=..").click();
  await p.click('#form-ajustes button[type="submit"]');
  await toastCon("Ajustes guardados");
  const { data: aj } = await servicio.from("ajustes").select("domicilio_activo, anticipo_porcentaje, ocultar_rebanadas_agotadas").eq("id", 1).single();
  ok(aj.domicilio_activo === false && aj.anticipo_porcentaje === 40, "ajustes: apagar domicilio y cambiar anticipo a 40 %");
  ok(aj.ocultar_rebanadas_agotadas === !ajOrig.ocultar_rebanadas_agotadas, "ajustes: “Ocultar rebanadas agotadas” se guarda");

  // ---------------------------------------------------------------- Calendario: día sin domicilio
  await servicio.from("fechas_bloqueadas").delete().eq("fecha", enDiez);
  await p.goto(`${B}/admin/#/pedidos/calendario?mes=${enDiez.slice(0, 7)}&dia=${enDiez}`);
  await p.locator('[data-accion="sin-domicilio"]').click();
  await p.fill('.hoja input[name="motivo"]', `${MARCA} sin moto`);
  await p.click('.hoja button[type="submit"]');
  await toastCon("solo se puede recoger");
  ok(((await servicio.rpc("fechas_sin_domicilio", { desde: enDiez, hasta: enDiez })).data || []).includes(enDiez), "calendario: “Sin domicilio” (el sitio solo ofrece recoger)");
  await shot("07-calendario-sin-domicilio");
  await p.click('[data-accion="desbloquear"]');
  await toastCon("normal");
  ok(((await servicio.rpc("fechas_sin_domicilio", { desde: enDiez, hasta: enDiez })).data || []).length === 0, "calendario: volver a entregar a domicilio");
} catch (e) {
  fallos++;
  console.log("  FALLA (excepción):", e.message.split("\n")[0]);
  await shot("error");
} finally {
  await servicio.from("pedidos").delete().like("cliente", `${MARCA}%`);
  await servicio.from("rebanadas").delete().eq("id", reb.id);
  await servicio.from("zonas_entrega").delete().like("nombre", `${MARCA}%`);
  await servicio.from("fechas_bloqueadas").delete().like("motivo", `${MARCA}%`);
  await servicio.from("intentos_pedido").delete().like("ip_hash", "prueba-%");
  const { id, actualizado_en, ...aj } = ajOrig;
  await servicio.from("ajustes").update(aj).eq("id", 1);
  await servicio.from("ajustes_privados").update({ datos_anticipo: privOrig.datos_anticipo, plantillas_whatsapp: privOrig.plantillas_whatsapp }).eq("id", 1);
  await br.close();
  srv.close();
}
ok(csp.length === 0, `sin violaciones de CSP${csp.length ? ": " + csp.join(" | ") : ""}`);
ok(errores.length === 0, `sin errores de JS${errores.length ? ": " + errores.join(" | ") : ""}`);
console.log(fallos ? `${fallos} FALLAS` : "TODO OK");
process.exit(fallos ? 1 : 0);
