// Utilidades compartidas por las funciones de /api (los archivos que empiezan con "_" no son rutas en Vercel).
// Hablan con Supabase por HTTP (sin librerías) y nunca devuelven ni registran claves.

// Proyecto de producción (no es secreto; mismo valor que SUPABASE_REF en scripts/site.config.mjs).
// En Production, si SUPABASE_URL apunta a otro proyecto, las funciones no se conectan (responden "configuración incompleta").
const REF_PRODUCCION = "ftfzhrvmawzohysfmocb";
const URL_SB = () => {
  const url = String(process.env.SUPABASE_URL || "").replace(/\/+$/, "");
  if (process.env.VERCEL_ENV === "production" && !url.startsWith(`https://${REF_PRODUCCION}.`)) {
    console.error("supabase: en Production, SUPABASE_URL no es el proyecto de producción; no se conecta");
    return "";
  }
  return url;
};
const PUBLICA = () => process.env.SUPABASE_PUBLISHABLE_KEY || "";
const SECRETA = () => process.env.SUPABASE_SECRET_KEY || "";

/** Llamada a la API de Supabase. clave: "publica" | "secreta"; token: sesión de la usuaria (opcional). */
async function sb(ruta, { metodo = "GET", clave = "publica", token, cuerpo, headers = {}, timeout = 15000 } = {}) {
  const k = clave === "secreta" ? SECRETA() : PUBLICA();
  const res = await fetch(`${URL_SB()}${ruta}`, {
    method: metodo,
    headers: {
      apikey: k,
      Authorization: `Bearer ${token || k}`,
      ...(cuerpo !== undefined && !(cuerpo instanceof Buffer) ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: cuerpo === undefined ? undefined : cuerpo instanceof Buffer || typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(timeout),
  });
  return res;
}

/** Los crons de Vercel mandan "Authorization: Bearer <CRON_SECRET>". */
function esCronAutorizado(req) {
  const secreto = process.env.CRON_SECRET;
  return !!secreto && req.headers.authorization === `Bearer ${secreto}`;
}

module.exports = { sb, esCronAutorizado, URL_SB, PUBLICA, SECRETA };
