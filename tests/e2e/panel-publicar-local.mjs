// "Publicar cambios" en local, de punta a punta y sin simulaciones: arranca `scripts/dev.mjs` (como `npm run dev`),
// entra al panel con la cuenta de prueba de dev y publica. /api/publicar reconstruye dist/ con Supabase dev (nunca el
// Deploy Hook) y el panel pasa a "Publicado en el sitio" cuando cambia /version.json, sin reiniciar el servidor.
// También revisa la cola: varias peticiones mientras reconstruye dejan solo una reconstrucción más.
// Nota: deja dist/ generado en modo rápido (como `npm run dev`).
// Uso: node tests/e2e/panel-publicar-local.mjs
import { spawn, spawnSync } from "node:child_process";
import { chromium } from "playwright-core";
import { CHROME, exigirDistDev } from "./_comun.mjs";
import { proyecto } from "../../scripts/lib/entorno.mjs";

const dev = proyecto("dev");
let fallos = 0;
const ok = (c, m) => { console.log(`${c ? "  OK  " : "  FALLA"} ${m}`); if (!c) fallos++; };

// ---------------------------------------------------------------- Servidor de desarrollo real
let salida = "";
const servidor = spawn(process.execPath, ["scripts/dev.mjs"], { env: { ...process.env, PORT: "5360" }, stdio: ["ignore", "pipe", "pipe"] });
servidor.stdout.on("data", (d) => { salida += d; });
servidor.stderr.on("data", (d) => { salida += d; });
const esperarSalida = async (patron, ms, desde = 0) => {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    const m = salida.slice(desde).match(patron);
    if (m) return m;
    if (servidor.exitCode !== null) throw new Error(`dev.mjs terminó (${servidor.exitCode})`);
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no apareció ${patron} en ${ms / 1000} s`);
};
const builds = () => (salida.match(/Build listo en/g) || []).length;
const cerrar = () => {
  if (servidor.exitCode !== null) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(servidor.pid), "/T", "/F"], { stdio: "ignore" });
  else servidor.kill();
};

let br;
try {
  const B = `http://localhost:${(await esperarSalida(/Servidor de desarrollo: http:\/\/localhost:(\d+)/, 180_000))[1]}`;
  exigirDistDev("dist", new URL(dev.url).hostname.split(".")[0]);

  br = await chromium.launch({ executablePath: CHROME });
  const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.route(/google-analytics\.com|analytics\.google\.com|google\.com\/(g|ccm)\/collect|googletagmanager\.com\/(g|td)\//, (r) => r.abort());
  const p = await ctx.newPage();
  const errores = [];
  p.on("pageerror", (e) => errores.push(e.message));
  const barra = () => p.locator("#barra-publicar .publicar");
  const textoBarra = async () => ((await barra().textContent().catch(() => "")) || "").replace(/\s+/g, " ").trim();
  const version = () => p.evaluate(async () => (await (await fetch(`/version.json?t=${Date.now()}`, { cache: "no-store" })).json()).version);

  await p.goto(`${B}/admin/`);
  await p.fill('input[name="correo"]', dev.env.TEST_ADMIN_EMAIL);
  await p.fill('input[name="contrasena"]', dev.env.TEST_ADMIN_PASSWORD);
  await p.click('#form-entrar button[type="submit"]');
  await p.locator("#rebanadas-hoy").waitFor({ timeout: 20000 });

  // ---------------------------------------------------------------- Publicar: reconstruye y pasa a "Publicado"
  await p.evaluate(() => localStorage.setItem("cdc-panel-publicar", JSON.stringify({ pendiente: true })));
  await p.goto(`${B}/admin/#/catalogo`);
  await barra().filter({ hasText: "Tienes cambios sin publicar" }).waitFor({ timeout: 15000 });
  const v0 = await version();
  const antes = salida.length, buildsAntes = builds();
  await p.click('#barra-publicar [data-accion="publicar"]');
  await p.locator("#barra-publicar .publicar.publicando").waitFor({ timeout: 10000 });
  ok(!(await textoBarra()).includes("no está configurada"), "local: sin “La publicación no está configurada”");
  await esperarSalida(/Publicar \(panel\) -> recompilando/, 10000, antes);
  ok(true, "local: /api/publicar pidió la reconstrucción a dev.mjs");
  await p.locator("#barra-publicar .publicar.listo").waitFor({ timeout: 180_000 });
  ok((await textoBarra()).includes("Publicado en el sitio"), "local: “Publicado en el sitio” al terminar la reconstrucción");
  ok(builds() === buildsAntes + 1, "local: una reconstrucción");
  ok((await version()) !== v0, "local: /version.json cambió y el servidor lo sirve sin reiniciar");
  ok(!/api\.vercel\.com|Deploy Hook/i.test(salida), "local: nunca se usa el Deploy Hook");

  // ---------------------------------------------------------------- Cola: varias peticiones -> en curso + una más
  const desde = salida.length, b0 = builds();
  const estados = await p.evaluate(async () => {
    const token = JSON.parse(localStorage.getItem("cdc-panel-sesion")).access_token; // storageKey de src/admin/lib/sb.js
    const pedir = () => fetch("/api/publicar", { method: "POST", headers: { Authorization: `Bearer ${token}` } }).then((r) => r.status);
    const a = await pedir();
    return [a, ...(await Promise.all([pedir(), pedir()]))];
  });
  ok(estados.every((s) => s === 202), `cola: todas responden 202 sin esperar el build (${estados.join(", ")})`);
  await esperarSalida(/queda una más en cola/, 10000, desde);
  const fin = Date.now() + 240_000;
  while (builds() < b0 + 2 && Date.now() < fin) await new Promise((r) => setTimeout(r, 500));
  await new Promise((r) => setTimeout(r, 5000));
  ok(builds() === b0 + 2, `cola: en curso + una sola más (${builds() - b0} reconstrucciones)`);
  ok(errores.length === 0, `sin errores de JS${errores.length ? ": " + errores.join(" | ") : ""}`);
} catch (e) {
  fallos++;
  console.log("  FALLA (excepción):", e.message.split("\n")[0]);
} finally {
  if (br) await br.close();
  cerrar();
}
console.log(fallos ? `${fallos} FALLAS` : "TODO OK");
process.exit(fallos ? 1 : 0);
