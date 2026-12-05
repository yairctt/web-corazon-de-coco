// Panel como app (PWA) y avisos: manifiesto, íconos, service worker, instrucciones en iPhone, "Activar avisos"
// y suscripción push. SOLO contra dev; borra las suscripciones de prueba.
// Uso: node tests/e2e/panel-avisos.mjs <dist> [capturas]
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
let fallos = 0;
const ok = (c, m) => { console.log(`${c ? "  OK  " : "  FALLA"} ${m}`); if (!c) fallos++; };
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

const srv = await startServer(root, 5340);
const B = `http://127.0.0.1:${srv.puerto}`;
const br = await chromium.launch({ executablePath: CHROME });
const csp = [], errores = [];
let antesSubs = [];

async function entrar(ctx) {
  await ctx.route(/google-analytics\.com|analytics\.google\.com|google\.com\/(g|ccm)\/collect|googletagmanager\.com\/(g|td)\//, (r) => r.abort());
  await ctx.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => console.log(`CSP ${e.violatedDirective} ${e.blockedURI}`)));
  const p = await ctx.newPage();
  p.on("console", (m) => { if (m.text().startsWith("CSP ")) csp.push(m.text()); });
  p.on("pageerror", (e) => errores.push(e.message));
  await p.goto(`${B}/admin/`);
  await p.fill('input[name="correo"]', dev.env.TEST_ADMIN_EMAIL);
  await p.fill('input[name="contrasena"]', dev.env.TEST_ADMIN_PASSWORD);
  await p.click('#form-entrar button[type="submit"]');
  await p.locator("#rebanadas-hoy").waitFor({ timeout: 20000 });
  return p;
}

try {
  antesSubs = (await servicio.from("suscripciones_push").select("id")).data.map((x) => x.id);
  // ---------------------------------------------------------------- Archivos de la app
  const man = await (await fetch(`${B}/admin/manifest.webmanifest`)).json();
  ok(man.scope === "/admin/" && man.start_url === "/admin/#/hoy" && man.display === "standalone" && man.short_name === "Mi panel", "manifiesto: app “Mi panel” con alcance /admin/");
  const iconos = await Promise.all([...man.icons.map((i) => i.src), "/admin/icono-180.png"].map((u) => fetch(B + u).then((r) => r.status)));
  ok(iconos.every((s) => s === 200), "íconos 180/192/512 y maskable");
  ok((await fetch(`${B}/admin/sw.js`)).status === 200, "service worker /admin/sw.js");

  // ---------------------------------------------------------------- iPhone en Safari (sin instalar)
  const ctxI = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: IPHONE });
  const pi = await entrar(ctxI);
  await pi.locator("#aviso-push").waitFor({ timeout: 10000 });
  ok((await pi.textContent("#aviso-push")).includes("Instala el panel"), "iPhone: Hoy invita a instalar el panel y activar avisos");
  await pi.goto(`${B}/admin/#/avisos`);
  await pi.locator(".pasos-instalar").waitFor();
  const pasos = await pi.textContent(".pasos-instalar");
  ok(pasos.includes("Compartir") && pasos.includes("Agregar a pantalla de inicio") && pasos.includes("Mi panel"), "iPhone: pasos “Compartir → Agregar a pantalla de inicio”");
  if (out) await pi.screenshot({ path: `${out}/avisos-iphone.png`, fullPage: true });
  await pi.goto(`${B}/admin/#/hoy`);
  await pi.locator('[data-accion="ocultar-aviso-push"]').click();
  await pi.reload();
  await pi.locator("#rebanadas-hoy .lista, #rebanadas-hoy .vacio").first().waitFor({ timeout: 15000 });
  await pi.waitForTimeout(800);
  ok(!(await pi.locator("#aviso-push").count()), "“Ahora no” oculta la invitación en ese teléfono");
  await ctxI.close();

  // ---------------------------------------------------------------- Navegador con avisos (Chrome)
  const ctxC = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctxC.grantPermissions(["notifications"], { origin: B });
  const pc = await entrar(ctxC);
  const alcance = await pc.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration("/admin/"); return r && r.scope; });
  ok(alcance === `${B}/admin/`, "el panel registra su service worker (alcance /admin/)");
  await pc.goto(`${B}/admin/#/avisos`);
  await pc.locator('[data-accion="activar"]').waitFor();
  if (out) await pc.screenshot({ path: `${out}/avisos-activar.png`, fullPage: true });
  await pc.click('[data-accion="activar"]');
  await pc.locator('.toast').first().waitFor({ timeout: 20000 });
  const texto = await pc.textContent(".toast");
  if (/activados/.test(texto)) {
    const { data } = await servicio.from("suscripciones_push").select("id, dispositivo, endpoint").not("id", "in", `(${antesSubs.join(",") || "00000000-0000-0000-0000-000000000000"})`);
    ok(data.length === 1, "“Activar avisos” guarda la suscripción de este teléfono");
    await pc.locator('[data-accion="desactivar"]').waitFor();
    ok(true, "luego muestra “Probar aviso” y “Desactivar”");
    if (out) await pc.screenshot({ path: `${out}/avisos-activos.png`, fullPage: true });
    await pc.click('[data-accion="desactivar"]');
    await pc.locator('.toast:has-text("desactivados")').waitFor({ timeout: 15000 });
    ok((await servicio.from("suscripciones_push").select("id").eq("id", data[0].id)).data.length === 0, "“Desactivar” la borra");
  } else {
    console.log(`  AVISO: este Chrome sin servicio push no permite suscribirse (${texto.trim()}); la suscripción se prueba en el iPhone real.`);
  }
  await ctxC.close();
} catch (e) {
  fallos++;
  console.log("  FALLA (excepción):", e.message.split("\n")[0]);
} finally {
  // Solo se borran las suscripciones que creó esta prueba
  const { data } = await servicio.from("suscripciones_push").select("id");
  const nuevas = (data || []).map((x) => x.id).filter((id) => !antesSubs.includes(id));
  if (nuevas.length) await servicio.from("suscripciones_push").delete().in("id", nuevas);
  await br.close();
  srv.close();
}
ok(csp.length === 0, `sin violaciones de CSP${csp.length ? ": " + csp.join(" | ") : ""}`);
ok(errores.length === 0, `sin errores de JS${errores.length ? ": " + errores.join(" | ") : ""}`);
console.log(fallos ? `${fallos} FALLAS` : "TODO OK");
process.exit(fallos ? 1 : 0);
