// Comprueba en un despliegue (Preview o producción) que las redirecciones respondan 308/307 reales.
//   node scripts/verificar-redirecciones.mjs https://<url-del-preview> [--prod]
// Lee la tabla "redirecciones" (lectura pública) del proyecto dev, o de producción con --prod, y pide cada
// URL de origen sin seguir la redirección. Solo hace peticiones GET: no cambia nada.
import { proyecto } from "./lib/entorno.mjs";
import { configVercel } from "./lib/vercel-config.mjs";

const base = (process.argv[2] || "").replace(/\/+$/, "");
if (!/^https?:\/\//.test(base)) {
  console.error("Uso: node scripts/verificar-redirecciones.mjs https://<url-del-despliegue> [--prod]");
  process.exit(2);
}
const p = proyecto(process.argv.includes("--prod") ? "prod" : "dev");
const r = await fetch(`${p.url}/rest/v1/redirecciones?select=origen,destino,permanente&order=origen`, { headers: { apikey: p.publishable } });
const dinamicas = (await r.json()).map((f) => ({ source: f.origen, destination: f.destino, permanent: f.permanente !== false }));
const fijas = (await configVercel()).redirects.filter((x) => !x.has && !x.source.includes(":"));

let fallos = 0;
for (const red of [...fijas, ...dinamicas]) {
  const res = await fetch(base + red.source, { redirect: "manual" });
  const esperado = red.permanent === false ? 307 : 308;
  const destino = new URL(res.headers.get("location") || "", base).pathname;
  const ok = res.status === esperado && destino === red.destination;
  if (!ok) fallos++;
  console.log(`${ok ? "OK   " : "FALLA"} ${red.source} -> ${res.status} ${destino}${ok ? "" : ` (esperado ${esperado} ${red.destination})`}`);
}
console.log(`${fijas.length} fijas + ${dinamicas.length} de Supabase: ${fallos ? `${fallos} FALLAS` : "todo bien"}`);
process.exit(fallos ? 1 : 0);
