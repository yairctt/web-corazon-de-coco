// Panel: casilla "Avisar por correo" al cambiar el estado de un pedido (hoja de acciones y formulario).
// - Marcada por defecto y solo si el pedido tiene correo y el estado manda correo.
// - Si el envío falla (se simula un 502), el estado se guarda igual y la hoja lo indica.
// - Sin la casilla marcada no se llama a /api/correo. En local, /api/correo corre en modo prueba (no envía).
// A 390 px, SOLO contra Supabase dev. Limpia lo que crea.
// Uso: node tests/e2e/panel-correos.mjs <dist> [capturas]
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
const MARCA = `Prueba Correos ${crypto.randomUUID().slice(0, 6).replace(/\d/g, (d) => "ghijklmnop"[d])}`;
let fallos = 0;
const ok = (c, m) => { console.log(`${c ? "  OK  " : "  FALLA"} ${m}`); if (!c) fallos++; };

const crear = async (quien, extra = {}) => (await servicio.from("pedidos").insert({
  cliente: `${MARCA} ${quien}`, telefono: `288${crypto.randomInt(1000000, 9999999)}`, fecha: "2030-01-07", hora: "12:00",
  estado: "nuevo", tipo: "rebanadas", origen: "web", total: 120, correo: "cliente.prueba@example.com", ...extra,
}).select("id, folio").single()).data;
const estadoDe = async (id) => (await servicio.from("pedidos").select("estado, correo, motivo_rechazo").eq("id", id).single()).data;

const pA = await crear("Ana");
const pB = await crear("Beto");
const pC = await crear("Sin Correo", { correo: null });

const srv = await startServer(root, 5350, { api: true });
const B = `http://127.0.0.1:${srv.puerto}`;
const br = await chromium.launch({ executablePath: CHROME });
const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await ctx.route(/google-analytics\.com|analytics\.google\.com|google\.com\/(g|ccm)\/collect|googletagmanager\.com\/(g|td)\//, (r) => r.abort());
await ctx.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => console.log(`CSP ${e.violatedDirective} ${e.blockedURI}`)));
const p = await ctx.newPage();
const csp = [], errores = [], llamadas = [];
p.on("console", (m) => { if (m.text().startsWith("CSP ")) csp.push(m.text()); });
p.on("pageerror", (e) => errores.push(e.message));
p.on("request", (r) => { if (r.url().includes("/api/correo")) llamadas.push(JSON.parse(r.postData() || "{}")); });
const shot = (n) => out && p.screenshot({ path: `${out}/${n}.png` });
const texto = async (sel) => ((await p.locator(sel).first().textContent({ timeout: 5000 }).catch(() => "")) || "").trim();
const abrir = async (id) => {
  await p.locator(".hoja").waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
  await p.goto(`${B}/admin/#/pedidos/${id}`);
  await p.locator("#form-pedido").waitFor({ timeout: 15000 });
};

try {
  await p.goto(`${B}/admin/`);
  await p.fill('input[name="correo"]', dev.env.TEST_ADMIN_EMAIL);
  await p.fill('input[name="contrasena"]', dev.env.TEST_ADMIN_PASSWORD);
  await p.click('#form-entrar button[type="submit"]');
  await p.locator("#rebanadas-hoy").waitFor({ timeout: 20000 });

  // ---------------------------------------------------------------- Aceptar: casilla marcada; el envío falla
  await abrir(pA.id);
  ok((await p.inputValue('#form-pedido [name="correo"]')) === "cliente.prueba@example.com", "formulario: muestra el correo del cliente");
  await p.click('[data-flujo="confirmado"]');
  const casilla = p.locator('.hoja input[name="avisar_correo"]');
  await casilla.waitFor();
  ok(await casilla.isChecked(), "Aceptar: “Avisar por correo” aparece marcada");
  ok((await texto(".hoja .casillas")).includes("cliente.prueba@example.com"), "dice a qué correo le llega");
  const caja = await p.locator(".hoja .casillas label").boundingBox();
  ok(caja && caja.height >= 44, "la casilla se puede tocar cómodo (44 px)");
  await shot("hoja-avisar-correo");
  await p.route("**/api/correo", (r) => r.fulfill({ status: 502, contentType: "application/json", body: '{"ok":false}' }));
  await p.click('.hoja button[type="submit"]');
  await p.locator('.hoja [data-correo="fallo"]').waitFor({ timeout: 15000 });
  ok(/No se pudo mandar el correo/.test(await texto('.hoja [data-correo="fallo"]')) && /sí se guardó/.test(await texto('.hoja [data-correo="fallo"]')), "si el correo falla, la hoja lo dice (y que el cambio sí se guardó)");
  ok(await p.locator('.hoja [data-r="wa"]').count() === 1, "y sigue ofreciendo el mensaje de WhatsApp");
  ok((await estadoDe(pA.id)).estado === "confirmado", "el estado se guardó aunque el correo falló");
  ok(llamadas.at(-1).pedido === pA.id && llamadas.at(-1).estado === "confirmado", "pidió el correo del estado que se guardó");
  await shot("hoja-correo-fallo");
  await p.unroute("**/api/correo");
  await p.click('.hoja [data-r="cerrar"]');

  // ---------------------------------------------------------------- Listo: /api/correo de verdad (modo prueba en local)
  await abrir(pA.id);
  await p.click('[data-flujo="listo"]');
  await p.locator('.hoja input[name="avisar_correo"]').first().waitFor();
  await p.waitForTimeout(300);
  ok(await p.locator(".hoja").count() === 1, "después de una acción en el detalle, la siguiente abre una sola hoja");
  await p.click('.hoja button[type="submit"]');
  await p.locator('.hoja [data-correo="ok"]').waitFor({ timeout: 15000 });
  ok(/modo prueba/.test(await texto('.hoja [data-correo="ok"]')), "Listo: en local el correo queda en modo prueba (no se envía)");
  ok((await estadoDe(pA.id)).estado === "listo", "Confirmado → Listo");
  await p.click('.hoja [data-r="cerrar"]');

  // ---------------------------------------------------------------- No aceptar sin la casilla: no llama a /api/correo
  await abrir(pB.id);
  await p.click('[data-flujo="rechazado"]');
  await p.locator('.hoja input[name="motivo"]').waitFor();
  ok(/y en el correo/.test(await texto('.hoja label:has(input[name="motivo"]) .etiqueta')), "el motivo avisa que también va en el correo");
  await p.fill('.hoja input[name="motivo"]', "  ya   no hay lugar ese día ");
  await p.uncheck('.hoja input[name="avisar_correo"]');
  const antes = llamadas.length;
  await p.click('.hoja button[type="submit"]');
  await p.locator('.hoja [data-r="wa"]').waitFor();
  ok(llamadas.length === antes && await p.locator(".hoja [data-correo]").count() === 0, "sin la casilla marcada no se manda correo");
  const b = await estadoDe(pB.id);
  ok(b.estado === "rechazado" && b.motivo_rechazo === "ya no hay lugar ese día", "No aceptar: motivo guardado limpio");
  await p.click('.hoja [data-r="cerrar"]');

  // ---------------------------------------------------------------- Sin correo: no hay casilla
  await abrir(pC.id);
  await p.click('[data-flujo="confirmado"]');
  await p.locator('.hoja button[type="submit"]').waitFor();
  ok(await p.locator('.hoja input[name="avisar_correo"]').count() === 0, "pedido sin correo: no aparece la casilla");
  await p.click('.hoja [data-r="no"]');

  // ---------------------------------------------------------------- Formulario: cambiar el estado a mano
  await abrir(pA.id);
  ok(await p.locator('#correo-estado input[name="avisar_correo"]').count() === 0, "formulario: sin cambiar el estado no hay casilla");
  await p.selectOption('#form-pedido [name="estado"]', "en_preparacion");
  ok(await p.locator('#correo-estado input[name="avisar_correo"]').count() === 0, "En preparación no manda correo: sin casilla");
  await p.selectOption('#form-pedido [name="estado"]', "cancelado");
  await p.locator('#correo-estado input[name="avisar_correo"]').waitFor();
  ok(await p.locator('#correo-estado input[name="avisar_correo"]').isChecked(), "Cancelado: casilla marcada");
  await p.fill('#form-pedido [name="correo"]', " Nuevo.Correo@Example.com ");
  await shot("formulario-avisar-correo");
  const antesForm = llamadas.length;
  await p.click('#form-pedido button[type="submit"]');
  await p.locator(".toast", { hasText: "modo prueba" }).first().waitFor({ timeout: 15000 });
  const a = await estadoDe(pA.id);
  ok(a.estado === "cancelado" && a.correo === "nuevo.correo@example.com", "formulario: guarda el estado y el correo en minúsculas");
  ok(llamadas.length === antesForm + 1 && llamadas.at(-1).estado === "cancelado", "y pide el correo de “Cancelado”");
} catch (e) {
  fallos++;
  console.log("  FALLA (excepción):", e.message.split("\n")[0]);
  await shot("error");
} finally {
  await servicio.from("pedidos").delete().like("cliente", `${MARCA}%`);
  await br.close();
  srv.close();
}
ok(csp.length === 0, `sin violaciones de CSP${csp.length ? ": " + csp.join(" | ") : ""}`);
ok(errores.length === 0, `sin errores de JS${errores.length ? ": " + errores.join(" | ") : ""}`);
console.log(fallos ? `${fallos} FALLAS` : "TODO OK");
process.exit(fallos ? 1 : 0);
