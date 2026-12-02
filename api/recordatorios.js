// POST /api/recordatorios — la llama Supabase (pg_cron + pg_net) cada 15 minutos.
// Si hay pedidos "Nuevo" que nadie ha abierto en el panel en más de 2 horas, manda un recordatorio
// (push y correo) una sola vez por pedido. Protegida con RECORDATORIOS_SECRET (cabecera Authorization: Bearer).
const { sb, URL_SB, SECRETA } = require("./_lib/supabase");
const { avisarRecordatorio } = require("./_lib/avisos");

const ESPERA_MS = 2 * 3600 * 1000;

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const secreto = process.env.RECORDATORIOS_SECRET;
  if (!secreto || req.headers.authorization !== `Bearer ${secreto}`) return res.status(401).json({ error: "No autorizado" });
  if (!URL_SB() || !SECRETA()) return res.status(500).json({ error: "Configuración incompleta" });
  const limite = new Date(Date.now() - ESPERA_MS).toISOString();
  try {
    const r = await sb(`/rest/v1/pedidos?select=id,folio,tipo,fecha&estado=eq.nuevo&visto_en=is.null&recordatorio_en=is.null&creado_en=lt.${encodeURIComponent(limite)}&order=creado_en`, { clave: "secreta" });
    if (!r.ok) throw new Error(`Supabase ${r.status}`);
    const pendientes = await r.json();
    if (!pendientes.length) return res.status(200).json({ ok: true, recordados: 0 });
    await module.exports.avisar(pendientes);
    const ids = pendientes.map((p) => p.id).join(",");
    const u = await sb(`/rest/v1/pedidos?id=in.(${ids})`, { metodo: "PATCH", clave: "secreta", cuerpo: { recordatorio_en: new Date().toISOString() } });
    if (!u.ok) throw new Error(`Supabase ${u.status}`);
    return res.status(200).json({ ok: true, recordados: pendientes.length });
  } catch (e) {
    console.error("recordatorios:", e.message);
    return res.status(502).json({ ok: false });
  }
};
module.exports.avisar = avisarRecordatorio; // las pruebas lo reemplazan
