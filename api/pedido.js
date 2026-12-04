// POST /api/pedido — recibe un pedido del sitio (rebanadas desde la bandeja o pastel desde el cotizador).
//
// 1. Solo POST con JSON pequeño y desde el propio sitio (cabecera Origin).
// 2. Cloudflare Turnstile (anti-robots) con TURNSTILE_SECRET_KEY.
// 3. Huellas HMAC (HASH_SALT) de la conexión y del teléfono para los límites: nunca se guardan en claro.
// 4. crear_pedido_con_referencias() (envuelve a crear_pedido_web()) en Supabase con la clave secreta: valida fecha, franja, capacidad, entrega e inventario
//    en una sola transacción, adjunta diseño del catálogo y fotos, y devuelve folio y token de seguimiento.
//    Con fotos, el "pase" de /api/referencias reemplaza a la segunda verificación de Turnstile.
// Nunca registra datos personales: solo códigos de error.
const { sb, URL_SB, SECRETA } = require("./_lib/supabase");
const { mensajePedido } = require("./_lib/mensajes-pedido");
const { avisarPedidoNuevo } = require("./_lib/avisos");
const { origenPermitido, huella, ipDe, verificarTurnstile, paseValido } = require("./_lib/web");

const MAX_BYTES = 8000;
const telefonoNormal = (t) => { let d = String(t || "").replace(/\D/g, ""); if (d.length > 10) d = d.slice(-10); return d; };

/** Solo los campos que espera crear_pedido_web (lo demás se ignora). */
function limpiar(b) {
  const texto = (v, max) => (typeof v === "string" ? v.slice(0, max) : undefined);
  const p = {
    tipo: texto(b.tipo, 20), nombre: texto(b.nombre, 120), telefono: texto(b.telefono, 30), fecha: texto(b.fecha, 10),
    franja: texto(b.franja, 11), entrega: texto(b.entrega, 12), zona_id: texto(b.zona_id, 36) || undefined,
    colonia: texto(b.colonia, 120), direccion: texto(b.direccion, 400), notas: texto(b.notas, 600),
    aviso_privacidad: b.aviso_privacidad === true,
  };
  if (p.tipo === "rebanadas" && Array.isArray(b.items)) {
    p.items = b.items.slice(0, 25).map((i) => ({ clave: texto(i && i.clave, 80), cantidad: Number.isInteger(i && i.cantidad) ? i.cantidad : 0 }));
  }
  if (p.tipo === "pastel" && b.cotizacion && typeof b.cotizacion === "object" && !Array.isArray(b.cotizacion)) {
    p.cotizacion = Object.fromEntries(Object.entries(b.cotizacion).slice(0, 15).map(([k, v]) => [String(k).slice(0, 30), typeof v === "string" ? v.slice(0, 500) : v === null || typeof v === "number" ? v : String(v).slice(0, 200)]));
    if (Number.isFinite(Number(b.precio_referencia)) && b.precio_referencia !== null && b.precio_referencia !== "") p.precio_referencia = Number(b.precio_referencia);
    // Diseño del catálogo ("<categoria>/<slug>") y fotos del cliente ya subidas con /api/referencias
    if (typeof b.diseno === "string" && /^[a-z0-9-]{1,80}\/[a-z0-9-]{1,120}$/.test(b.diseno)) p.diseno = b.diseno;
    const r = b.referencias;
    if (r && typeof r === "object" && !Array.isArray(r)) {
      p.referencias = { subida: texto(r.subida, 36), rutas: Array.isArray(r.rutas) ? r.rutas.slice(0, 4).map((x) => texto(x, 60)) : [] };
    }
  }
  return p;
}

const responder = (res, codigo) => {
  const m = mensajePedido(codigo);
  return res.status(m.estado).json({ ok: false, codigo: m.codigo, mensaje: m.mensaje, campo: m.campo });
};

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, mensaje: "Método no permitido" });
  }
  if (!URL_SB() || !SECRETA() || !process.env.TURNSTILE_SECRET_KEY || !process.env.HASH_SALT) {
    console.error("pedido: faltan variables (SUPABASE_URL, SUPABASE_SECRET_KEY, TURNSTILE_SECRET_KEY o HASH_SALT)");
    return responder(res, "error");
  }
  if (!origenPermitido(req.headers.origin)) return responder(res, "origen");
  const cuerpo = req.body;
  if (!cuerpo || typeof cuerpo !== "object" || Array.isArray(cuerpo) || JSON.stringify(cuerpo).length > MAX_BYTES) return responder(res, "datos_invalidos");

  const ip = ipDe(req);
  const p = limpiar(cuerpo);
  // Con fotos, /api/referencias ya hizo la verificación y entregó un pase para esa subida
  const conPase = !!(p.referencias && paseValido(cuerpo.pase, p.referencias.subida));
  if (!conPase && !(await verificarTurnstile(cuerpo.turnstile, ip, "pedido"))) return responder(res, "verificacion");

  let r;
  try {
    r = await sb("/rest/v1/rpc/crear_pedido_con_referencias", {
      metodo: "POST", clave: "secreta",
      cuerpo: { p, p_ip_hash: huella("ip", ip), p_telefono_hash: huella("tel", telefonoNormal(p.telefono)) },
    });
  } catch (e) {
    console.error("pedido: Supabase no respondió:", e.message);
    return responder(res, "error");
  }
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    const codigo = e.code === "P0001" ? e.message : "error";
    if (codigo === "error") console.error(`pedido: error ${r.status} ${e.code || ""}`);
    const m = mensajePedido(codigo);
    // Si falta inventario, se avisa cuál rebanada (su clave) para marcarla en la bandeja
    return res.status(m.estado).json({ ok: false, codigo: m.codigo, mensaje: m.mensaje, campo: m.campo, clave: codigo === "sin_existencias" ? e.details || null : null });
  }
  const d = await r.json();
  // Aviso a la dueña (push y correo). Nunca hace fallar el pedido; el resumen no lleva teléfono ni dirección.
  try {
    await module.exports.avisar({
      id: d.id, folio: d.folio, tipo: p.tipo, fecha: p.fecha, franja: p.franja, entrega: p.entrega,
      nombre: (p.nombre || "").trim().split(/\s+/)[0],
      resumen: p.tipo === "rebanadas" ? (p.items || []).map((i) => `${i.cantidad}× ${String(i.clave).replace(/-/g, " ")}`).join(", ")
        : [(p.cotizacion && p.cotizacion.resumen) || "Pastel personalizado", d.fotos ? `${d.fotos} foto${d.fotos === 1 ? "" : "s"} de referencia` : ""].filter(Boolean).join(" · "),
    });
  } catch (e) { console.error("pedido: aviso falló", e.message); }
  return res.status(201).json({
    ok: true, folio: d.folio, token: d.token, seguimiento: `/pedido/${d.token}`,
    total: d.total, costo_envio: d.costo_envio, envio_por_cotizar: d.envio_por_cotizar, fotos: d.fotos || 0, diseno: d.diseno || null,
  });
};

module.exports.origenPermitido = origenPermitido;
module.exports.avisar = avisarPedidoNuevo; // las pruebas lo reemplazan para no mandar avisos reales
