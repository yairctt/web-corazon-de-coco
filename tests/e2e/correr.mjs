// Corre todas las pruebas de navegador (390 px) contra dist/ generado con Supabase DEV.
//   npm run test:e2e            (primero: npm run build)
//   npm run test:e2e -- panel   (solo las que contienen "panel" en el nombre)
// Requisitos: Google Chrome instalado (o CHROME_PATH) y .env con las claves de dev y la cuenta TEST_ADMIN.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { proyecto } from "../../scripts/lib/entorno.mjs";
import { exigirDistDev, CHROME } from "./_comun.mjs";

const DIR = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const filtro = process.argv[2] || "";
const dev = proyecto("dev");
exigirDistDev("dist", new URL(dev.url).hostname.split(".")[0]);
if (!CHROME || !fs.existsSync(CHROME)) { console.error(`No se encontró Chrome (${CHROME}). Instálalo o define CHROME_PATH.`); process.exit(2); }

const PRUEBAS = ["sitio-acciones", "sitio-navegacion", "sitio-en-vivo", "sitio-calendario", "sitio-compartir", "sitio-csp", "sitio-campos", "sitio-producto", "sitio-catalogo", "pedido-web", "validacion", "referencias", "panel", "panel-pedidos", "panel-correos", "panel-avisos", "panel-jpeg", "pulido-ux", "panel-publicar", "panel-publicar-local", "panel-temporadas"]
  .filter((n) => n.includes(filtro));
let fallidas = 0;
for (const n of PRUEBAS) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(DIR, `${n}.mjs`), "dist"], { encoding: "utf8", timeout: 15 * 60 * 1000 });
  const salida = `${r.stdout || ""}${r.stderr || ""}`;
  const bien = r.status === 0 && /TODO OK/.test(salida) && !/FALLA/.test(salida);
  if (!bien) fallidas++;
  console.log(`${bien ? "OK   " : "FALLA"} ${n.padEnd(18)} ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  if (!bien) console.log(salida.split("\n").filter((l) => /FALLA|Error|AVISO/.test(l)).slice(0, 10).map((l) => `      ${l.trim()}`).join("\n"));
}
console.log(fallidas ? `${fallidas} prueba(s) con fallas` : `Todas las pruebas de navegador pasaron (${PRUEBAS.length})`);
process.exit(fallidas ? 1 : 0);
