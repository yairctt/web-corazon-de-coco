// Imprime (JSON) las redirecciones guardadas en Supabase en el formato de "redirects" de Vercel.
// Lo ejecuta vercel.mjs al configurar cada despliegue. Usa la clave pública (la tabla es de lectura pública).
//   node scripts/redirecciones-vercel.mjs          -> usa SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY del entorno
const url = String(process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const clave = process.env.SUPABASE_PUBLISHABLE_KEY || "";
if (!url || !clave) {
  console.error("Faltan SUPABASE_URL o SUPABASE_PUBLISHABLE_KEY");
  process.exit(2);
}
const RUTA = /^\/[a-z0-9]+(?:[/-][a-z0-9]+)*$/; // rutas limpias del sitio (sin comodines ni caracteres especiales)

let filas;
// vercel.mjs le da 6 s (Vercel da 10 s a todo vercel.mjs): dos intentos cortos
for (let intento = 1; intento <= 2; intento++) {
  try {
    const r = await fetch(`${url}/rest/v1/redirecciones?select=origen,destino,permanente&order=origen`, {
      headers: { apikey: clave, Authorization: `Bearer ${clave}` }, signal: AbortSignal.timeout(2500),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    filas = await r.json();
    break;
  } catch (e) {
    if (intento === 2) { console.error(`No se pudieron leer las redirecciones: ${e.message}`); process.exit(1); }
    await new Promise((res) => setTimeout(res, 300));
  }
}
const redirects = filas
  .filter((f) => RUTA.test(f.origen) && RUTA.test(f.destino) && f.origen !== f.destino)
  .map((f) => ({ source: f.origen, destination: f.destino, permanent: f.permanente !== false }));
process.stdout.write(JSON.stringify(redirects));
