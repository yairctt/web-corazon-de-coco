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
/** Pide la URL sin seguir redirecciones y devuelve { status, destino } (ruta del Location). */
async function salto(ruta) {
  const res = await fetch(base + ruta, { redirect: "manual" });
  return { status: res.status, destino: new URL(res.headers.get("location") || "", base).pathname };
}

for (const red of [...fijas, ...dinamicas]) {
  const esperado = red.permanent === false ? 307 : 308;
  const primero = await salto(red.source);
  let ok = primero.status === esperado && primero.destino === red.destination;
  let detalle = `${primero.status} ${primero.destino}`;
  // Con cleanUrls, Vercel quita el .html (308) antes de aplicar los redirects: en dos saltos también es correcto
  if (!ok && red.source.endsWith(".html") && primero.status === 308 && primero.destino === red.source.slice(0, -5)) {
    const segundo = await salto(primero.destino);
    ok = segundo.status === esperado && segundo.destino === red.destination;
    detalle += ` -> ${segundo.status} ${segundo.destino} (2 saltos: cleanUrls)`;
  }
  if (!ok) fallos++;
  console.log(`${ok ? "OK   " : "FALLA"} ${red.source} -> ${detalle}${ok ? "" : ` (esperado ${esperado} ${red.destination})`}`);
}
console.log(`${fijas.length} fijas + ${dinamicas.length} de Supabase: ${fallos ? `${fallos} FALLAS` : "todo bien"}`);
process.exit(fallos ? 1 : 0);
