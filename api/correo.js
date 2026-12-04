// POST /api/correo — el panel avisa al cliente por correo después de cambiar el estado de un pedido
// (casilla "Avisar por correo"). Cuerpo: { pedido: <id>, estado: <estado que se acaba de guardar> }.
//
// - Solo administradoras con sesión (se verifica con es_admin() en Supabase).
// - El correo sale solo a pedidos.correo y según el estado actual del pedido; si el estado ya no es el que se guardó,
//   no se manda nada (409).
// - El estado ya quedó guardado antes de llamar aquí: si el envío falla, el panel lo indica y el pedido sigue igual.
// - En Preview y en local es modo prueba (ver _lib/correos-cliente.js).
// Nunca registra datos personales: solo códigos de error.
const { sb, URL_SB, PUBLICA, SECRETA } = require("./_lib/supabase");
const { avisarCliente, CORREO_POR_ESTADO } = require("./_lib/correos-cliente");

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MOTIVOS = {
  no_existe: [404, "Este pedido ya no existe."],
  estado_cambio: [409, "El pedido cambió de estado; no se mandó el correo."],
  sin_correo: [422, "Este pedido no tiene correo."],
  sin_correo_para_estado: [422, "En este estado no se manda correo."],
};

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, error: "Método no permitido" });
  }
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) return res.status(401).json({ ok: false, error: "Falta la sesión" });
  if (!URL_SB() || !PUBLICA() || !SECRETA()) {
    console.error("correo: faltan variables (SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY o SUPABASE_SECRET_KEY)");
    return res.status(500).json({ ok: false, error: "Configuración incompleta" });
  }
  const b = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
  if (typeof b.pedido !== "string" || !RE_UUID.test(b.pedido) || !Object.hasOwn(CORREO_POR_ESTADO, String(b.estado))) {
    return res.status(400).json({ ok: false, error: "Datos inválidos" });
  }

  try {
    const u = await sb("/auth/v1/user", { token });
    if (!u.ok) return res.status(401).json({ ok: false, error: "Sesión vencida" });
    const a = await sb("/rest/v1/rpc/es_admin", { metodo: "POST", token, cuerpo: {} });
    if (!a.ok || (await a.json()) !== true) return res.status(403).json({ ok: false, error: "Sin permiso" });
  } catch (e) {
    console.error("correo: no se pudo verificar la sesión:", e.message);
    return res.status(502).json({ ok: false, error: "No se pudo verificar la sesión" });
  }

  try {
    const r = await module.exports.avisar(b.pedido, { estado: b.estado });
    if (!r.ok) {
      const [estado, error] = MOTIVOS[r.motivo] || [422, "No se mandó el correo."];
      return res.status(estado).json({ ok: false, motivo: r.motivo, error });
    }
    return res.status(200).json({ ok: true, correo: r.clave, prueba: r.prueba });
  } catch (e) {
    console.error("correo: no se pudo enviar:", e.message);
    return res.status(502).json({ ok: false, error: "No se pudo mandar el correo" });
  }
};
module.exports.avisar = avisarCliente; // las pruebas lo reemplazan
