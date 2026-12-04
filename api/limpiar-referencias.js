// POST /api/limpiar-referencias — la llama Supabase (pg_cron + pg_net) cada hora.
// Borra del bucket privado "referencias" las fotos huérfanas (sin pedido después de 24 h), las de pedidos
// anonimizados (12 meses) y los archivos sin registro. Storage no deja borrar archivos desde SQL, por eso se
// hace aquí con la API de Storage. Protegida con RECORDATORIOS_SECRET (mismo secreto que /api/recordatorios).
const { sb, URL_SB, SECRETA } = require("./_lib/supabase");

async function limpiar() {
  const r = await sb("/rest/v1/rpc/referencias_por_borrar", { metodo: "POST", clave: "secreta", cuerpo: {} });
  if (!r.ok) throw new Error(`Supabase ${r.status}`);
  const rutas = await r.json();
  if (!rutas.length) return 0;
  // Storage borra en lotes; las rutas que ya no existen se ignoran
  for (let i = 0; i < rutas.length; i += 100) {
    const lote = rutas.slice(i, i + 100);
    const b = await sb("/storage/v1/object/referencias", { metodo: "DELETE", clave: "secreta", cuerpo: { prefixes: lote }, timeout: 20000 });
    if (!b.ok) throw new Error(`Storage ${b.status}`);
    const q = await sb("/rest/v1/rpc/referencias_borradas", { metodo: "POST", clave: "secreta", cuerpo: { p_rutas: lote } });
    if (!q.ok) throw new Error(`Supabase ${q.status}`);
  }
  return rutas.length;
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const secreto = process.env.RECORDATORIOS_SECRET;
  if (!secreto || req.headers.authorization !== `Bearer ${secreto}`) return res.status(401).json({ error: "No autorizado" });
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "Método no permitido" }); }
  if (!URL_SB() || !SECRETA()) return res.status(500).json({ error: "Configuración incompleta" });
  try {
    return res.status(200).json({ ok: true, borradas: await limpiar() });
  } catch (e) {
    console.error("limpiar-referencias:", e.message);
    return res.status(502).json({ ok: false });
  }
};
module.exports.limpiar = limpiar;
