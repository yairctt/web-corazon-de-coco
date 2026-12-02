// POST /api/avisos-prueba — botón "Probar aviso" del panel: manda una notificación de prueba a los teléfonos
// de la administradora que la pide (con su sesión). Sirve para confirmar que los avisos llegan.
const { sb, URL_SB, PUBLICA, SECRETA } = require("./_lib/supabase");
const { enviarPush } = require("./_lib/avisos");

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido" });
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) return res.status(401).json({ error: "Falta la sesión" });
  if (!URL_SB() || !PUBLICA() || !SECRETA()) return res.status(500).json({ error: "Configuración incompleta" });
  try {
    const u = await sb("/auth/v1/user", { token });
    if (!u.ok) return res.status(401).json({ error: "Sesión vencida" });
    const usuario = await u.json();
    const a = await sb("/rest/v1/rpc/es_admin", { metodo: "POST", token, cuerpo: {} });
    if (!a.ok || (await a.json()) !== true) return res.status(403).json({ error: "Sin permiso" });
    const r = await module.exports.enviar({ titulo: "Así se ven tus avisos", cuerpo: "Cuando llegue un pedido, te avisamos aquí.", url: "/admin/#/hoy", etiqueta: "prueba" }, { usuario: usuario.id });
    return res.status(200).json({ ok: true, ...r });
  } catch (e) {
    console.error("avisos-prueba:", e.message);
    return res.status(502).json({ ok: false });
  }
};
module.exports.enviar = enviarPush; // las pruebas lo reemplazan
