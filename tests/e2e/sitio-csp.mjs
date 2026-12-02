// Recorre las páginas y registra cualquier violación de CSP. Uso: node csp.mjs <dist>
import { chromium } from "playwright-core";
import { startServer, CHROME } from "./_comun.mjs";
import { esperar } from "./_esperar.mjs";
const srv = await startServer(process.argv[2], 5280);
const B = "http://127.0.0.1:5280";
const br = await chromium.launch({ executablePath: CHROME });
const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
// gtag.js sí se descarga (para probar la CSP); solo se bloquea el envío de datos a Analytics
await ctx.route(/google-analytics\.com|analytics\.google\.com|google\.com\/(g|ccm)\/collect|googletagmanager\.com\/(g|td)\//, (r) => r.abort());
// Además, se intercepta cualquier petición de medición que no haya cubierto la ruta anterior
ctx.on("request", (req) => { if (/collect\?/.test(req.url()) && /google/.test(req.url())) console.log("  AVISO: petición de medición no bloqueada:", req.url().slice(0, 80)); });
await ctx.addInitScript(() => {
  window.__csp = [];
  document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(`${e.violatedDirective} -> ${e.blockedURI || "(en línea)"} ${e.sourceFile ? "@" + e.sourceFile.split("/").pop() + ":" + e.lineNumber : ""}`));
});
const errores = [];
let total = 0;
const revisar = async (p, etiqueta) => {
  const v = await p.evaluate(() => window.__csp);
  total += v.length;
  console.log(`${v.length ? "  FALLA" : "  OK  "} ${etiqueta}${v.length ? ": " + v.join(" | ") : ""}`);
};
const p = await ctx.newPage();
p.on("pageerror", (e) => errores.push(e.message));
const visitar = async (ruta) => {
  await p.goto(B + ruta, { waitUntil: "domcontentloaded" });
  await esperar(p, () => document.documentElement.dataset.cdcEnVivo);
  await p.mouse.wheel(0, 400); // dispara la carga de gtag.js
  await p.waitForTimeout(2500);
};

await visitar("/");
const gtag = await p.evaluate(() => !!document.querySelector('script[src*="googletagmanager.com/gtag/js"]'));
await revisar(p, `inicio (en vivo + gtag.js cargado: ${gtag})`);
await p.click('.header-actions-group [data-accion="abrir-bandeja"]');
await revisar(p, "inicio: bandeja");

await visitar("/catalogo");
await p.evaluate(() => document.querySelector('#catalogo a.boutique-product-card').click());
await p.waitForTimeout(300);
await revisar(p, "catálogo + modal");

await visitar("/disenar");
await esperar(p, () => document.documentElement.dataset.cdcCalendario === "ok");
await revisar(p, "cotizador (calendario + RPC)");

for (const ruta of ["/catalogo/pasteles", "/catalogo/pasteles/pastel-dragon-ball", "/nosotros", "/contacto"]) {
  await visitar(ruta);
  await revisar(p, ruta);
}
console.log(errores.length ? "Errores de JS: " + errores.join(" | ") : "Sin errores de JS");
console.log(total ? `${total} VIOLACIONES DE CSP` : "TODO OK: ninguna violación de CSP");
await br.close(); srv.close();
