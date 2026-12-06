// POST /api/publicar — vuelve a generar el sitio (catálogo) con el Deploy Hook de Vercel.
// Solo para administradoras con sesión: la sesión se verifica en Supabase con la función
// solicitar_publicacion(), que además limita a una publicación cada 2 minutos.
// La URL del Deploy Hook vive solo en el servidor (VERCEL_DEPLOY_HOOK_URL) y nunca se devuelve ni se registra.
// Vercel responde 201 con { job: { id, state, createdAt } }: sin job.id no se considera iniciada.
//
// Según el entorno:
//  - Production (Vercel): Deploy Hook (lo de arriba). Si falta la variable: 500 "Falta configurar la publicación".
//  - Preview (VERCEL_ENV=preview): no se publica; 200 { estado: "vista-previa" } (el panel lo muestra como aviso).
//  - Local con `npm run dev`: scripts/dev.mjs deja una función en globalThis[RECONSTRUIR_LOCAL]; aquí se verifica
//    que sea admin, se pide la reconstrucción (la misma de dev, con Supabase dev) y se responde 202 sin esperarla.
//    La señal es esa función en memoria (no una variable de entorno) y se ignora siempre que se corre en Vercel.
const { sb, URL_SB, PUBLICA } = require("./_lib/supabase");

const RECONSTRUIR_LOCAL = Symbol.for("corazondcoco.reconstruirLocal");
const enVercel = () => Boolean(process.env.VERCEL || process.env.VERCEL_ENV || process.env.VERCEL_URL);
/** "vista-previa" | "local" | "hook" */
function modo() {
  if (enVercel()) return process.env.VERCEL_ENV === "preview" ? "vista-previa" : "hook";
  return typeof globalThis[RECONSTRUIR_LOCAL] === "function" ? "local" : "hook";
}

const PREFIJO_HOOK = "https://api.vercel.com/v1/integrations/deploy/";
const urlHook = () => {
  const url = String(process.env.VERCEL_DEPLOY_HOOK_URL || "").trim();
  return url.startsWith(PREFIJO_HOOK) && url.length > PREFIJO_HOOK.length ? url : "";
};

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Método no permitido" });
  }
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) return res.status(401).json({ error: "Falta la sesión" });
  const entorno = modo();
  if (entorno === "vista-previa") return res.status(200).json({ ok: true, estado: "vista-previa" });
  const hookUrl = entorno === "hook" ? urlHook() : "";
  if (entorno === "hook" && !hookUrl) {
    console.error("publicar: VERCEL_DEPLOY_HOOK_URL falta o no es un Deploy Hook de Vercel");
    return res.status(500).json({ error: "Falta configurar la publicación" });
  }
  if (!URL_SB() || !PUBLICA()) {
    console.error("publicar: faltan variables de entorno (SUPABASE_URL o SUPABASE_PUBLISHABLE_KEY)");
    return res.status(500).json({ error: "Configuración incompleta" });
  }
  if (entorno === "local") return publicarLocal(token, res);

  let solicitud;
  try {
    const r = await sb("/rest/v1/rpc/solicitar_publicacion", { metodo: "POST", token, cuerpo: {} });
    if (r.status === 401) return res.status(401).json({ error: "Sesión vencida" });
    if (r.status === 403) return res.status(403).json({ error: "Sin permiso" });
    if (!r.ok) throw new Error(`Supabase ${r.status}`);
    solicitud = await r.json();
  } catch (e) {
    console.error("publicar: no se pudo verificar la sesión:", e.message);
    return res.status(502).json({ error: "No se pudo verificar la sesión" });
  }
  if (!solicitud.permitido) return res.status(429).json({ error: "Hay una publicación en curso", espera: solicitud.espera });

  let job;
  try {
    const hook = await fetch(hookUrl, { method: "POST", signal: AbortSignal.timeout(15000) });
    const cuerpo = await hook.json().catch(() => null);
    const id = cuerpo && cuerpo.job && cuerpo.job.id;
    if (hook.status !== 201) throw new Error(`el Deploy Hook respondió ${hook.status}`);
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(id)) throw new Error("el Deploy Hook no devolvió job.id");
    job = id;
  } catch (e) {
    console.error(`publicar #${solicitud.id}:`, e.message);
    await sb("/rest/v1/rpc/marcar_publicacion_error", { metodo: "POST", token, cuerpo: { p_id: solicitud.id, p_detalle: e.message } }).catch(() => {});
    return res.status(502).json({ error: "No se pudo iniciar la publicación" });
  }

  console.log(`publicar #${solicitud.id}: despliegue iniciado (job ${job})`);
  await sb("/rest/v1/rpc/registrar_publicacion_job", { metodo: "POST", token, cuerpo: { p_id: solicitud.id, p_job: job } })
    .then((r) => { if (!r.ok) console.warn(`publicar #${solicitud.id}: no se guardó el job (${r.status})`); })
    .catch((e) => console.warn(`publicar #${solicitud.id}: no se guardó el job (${e.message})`));
  return res.status(202).json({ ok: true, id: solicitud.id, job });
};

/** Desarrollo: solo admins; reconstruye dist/ en segundo plano (una en curso + una más en cola, como al guardar). */
async function publicarLocal(token, res) {
  try {
    const r = await sb("/rest/v1/rpc/es_admin", { metodo: "POST", token, cuerpo: {} });
    if (r.status === 401) return res.status(401).json({ error: "Sesión vencida" });
    if (!r.ok) throw new Error(`Supabase ${r.status}`);
    if ((await r.json()) !== true) return res.status(403).json({ error: "Sin permiso" });
  } catch (e) {
    console.error("publicar (local): no se pudo verificar la sesión:", e.message);
    return res.status(502).json({ error: "No se pudo verificar la sesión" });
  }
  const { enCola } = globalThis[RECONSTRUIR_LOCAL]() || {};
  console.log(`publicar (local): ${enCola ? "ya hay una reconstrucción en curso; queda una más en cola" : "reconstruyendo el sitio…"}`);
  return res.status(202).json({ ok: true, local: true });
}
