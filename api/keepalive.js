// GET /api/keepalive — cron diario de Vercel: una consulta mínima para que el proyecto gratuito
// de Supabase no se pause por inactividad. Solo responde a Vercel (CRON_SECRET).
const { sb, esCronAutorizado } = require("./_lib/supabase");

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!esCronAutorizado(req)) return res.status(401).json({ error: "No autorizado" });
  try {
    const r = await sb("/rest/v1/ajustes?select=id&limit=1");
    if (!r.ok) throw new Error(`Supabase ${r.status}`);
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error("keepalive:", e.message);
    return res.status(502).json({ ok: false });
  }
};
