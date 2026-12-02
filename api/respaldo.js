// GET /api/respaldo — cron semanal de Vercel: respaldo de todas las tablas en el bucket privado "respaldos"
// (conserva los últimos 8). Solo responde a Vercel (CRON_SECRET). Necesita SUPABASE_SECRET_KEY (solo servidor).
const { esCronAutorizado, URL_SB, SECRETA } = require("./_lib/supabase");
const { hacerRespaldo } = require("./_lib/respaldo");

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!esCronAutorizado(req)) return res.status(401).json({ error: "No autorizado" });
  if (!URL_SB() || !SECRETA()) {
    console.error("respaldo: faltan SUPABASE_URL o SUPABASE_SECRET_KEY en las variables de entorno");
    return res.status(500).json({ ok: false, error: "Configuración incompleta" });
  }
  try {
    const r = await hacerRespaldo();
    console.log(`respaldo: ${r.archivo} (${Object.entries(r.conteos).map(([t, n]) => `${t} ${n}`).join(", ")}); borrados ${r.borrados}`);
    return res.status(200).json({ ok: true, archivo: r.archivo, conteos: r.conteos, borrados: r.borrados });
  } catch (e) {
    console.error("respaldo:", e.message);
    return res.status(502).json({ ok: false, error: e.message });
  }
};
