// POST /api/publicar-temporadas — la llama Supabase (pg_cron + pg_net, revisar_temporadas()) cuando una temporada
// vence o empieza, para volver a generar el sitio sin que la dueña toque «Publicar cambios».
// Protegida con RECORDATORIOS_SECRET (mismo secreto que /api/recordatorios). Solo Production llama al Deploy Hook;
// Preview y local responden sin publicar (como /api/publicar).
const PREFIJO_HOOK = "https://api.vercel.com/v1/integrations/deploy/";
const urlHook = () => {
  const url = String(process.env.VERCEL_DEPLOY_HOOK_URL || "").trim();
  return url.startsWith(PREFIJO_HOOK) && url.length > PREFIJO_HOOK.length ? url : "";
};

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const secreto = process.env.RECORDATORIOS_SECRET;
  if (!secreto || req.headers.authorization !== `Bearer ${secreto}`) return res.status(401).json({ error: "No autorizado" });
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "Método no permitido" }); }
  if (process.env.VERCEL_ENV !== "production") return res.status(200).json({ ok: true, estado: "sin-publicar" });
  const hook = urlHook();
  if (!hook) {
    console.error("publicar-temporadas: VERCEL_DEPLOY_HOOK_URL falta o no es un Deploy Hook de Vercel");
    return res.status(500).json({ error: "Falta configurar la publicación" });
  }
  try {
    const r = await fetch(hook, { method: "POST", signal: AbortSignal.timeout(15000) });
    if (r.status !== 201) throw new Error(`el Deploy Hook respondió ${r.status}`);
    console.log("publicar-temporadas: despliegue iniciado");
    return res.status(202).json({ ok: true });
  } catch (e) {
    console.error("publicar-temporadas:", e.message);
    return res.status(502).json({ ok: false });
  }
};
