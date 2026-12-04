// POST /api/pedido — recibe un pedido del sitio (rebanadas desde la bandeja o pastel desde el cotizador).
//
// 1. Solo POST con JSON pequeño y desde el propio sitio (cabecera Origin).
// 2. Valida y limpia cada campo con las mismas reglas que el formulario (src/js/comun/validacion.mjs);
//    si algo no cumple, responde 422 con el mensaje de cada campo (sin gastar la verificación de Turnstile).
// 3. Cloudflare Turnstile (anti-robots) con TURNSTILE_SECRET_KEY.
// 4. Huellas HMAC (HASH_SALT) de la conexión y del teléfono para los límites: nunca se guardan en claro.
// 5. crear_pedido_con_referencias() (envuelve a crear_pedido_web()) en Supabase con la clave secreta: valida fecha, franja, capacidad, entrega e inventario
//    en una sola transacción, adjunta diseño del catálogo y fotos, y devuelve folio y token de seguimiento.
//    Con fotos, el "pase" de /api/referencias reemplaza a la segunda verificación de Turnstile.
// 6. Avisos: a la dueña (push y correo) y, si el cliente dejó su correo, "Recibimos tu pedido" (modo prueba fuera
//    de Production). Ninguno hace fallar el pedido.
// Nunca registra datos personales: solo códigos de error.
const { sb, URL_SB, SECRETA } = require("./_lib/supabase");
const { mensajePedido } = require("./_lib/mensajes-pedido");
const { avisarPedidoNuevo } = require("./_lib/avisos");
const { avisarCliente } = require("./_lib/correos-cliente");
const { origenPermitido, huella, ipDe, verificarTurnstile, paseValido } = require("./_lib/web");

const MAX_BYTES = 8000;
// Reglas compartidas con el formulario (módulo ES: se carga una vez)
let reglas = null;
const cargarReglas = () => (reglas ||= import("../src/js/comun/validacion.mjs"));

// Campo con error -> código de mensajes-pedido.js (el mensaje que se envía es el de la regla, más preciso)
const CODIGO_CAMPO = {
  tipo: "tipo_invalido", items: "items_invalidos", fecha: "fecha_invalida", franja: "franja_invalida", entrega: "entrega_invalida",
  zona_id: "zona_invalida", colonia: "colonia_invalida", direccion: "direccion_invalida", nombre: "nombre_invalido",
  telefono: "telefono_invalido", correo: "correo_invalido", notas: "notas_largas", cotizacion: "cotizacion_invalida", dedicatoria: "dedicatoria_invalida",
  cambios: "cambios_invalidos", aviso_privacidad: "falta_aviso_privacidad",
};

/** Solo los campos que espera crear_pedido_web, validados y limpios. Devuelve { p, errores }. */
async function limpiar(b) {
  const { validarPedido } = await cargarReglas();
  const texto = (v, max) => (typeof v === "string" ? v.slice(0, max) : undefined);
  const entrada = {
    tipo: b.tipo, nombre: b.nombre, telefono: b.telefono, correo: b.correo, fecha: b.fecha, franja: b.franja, entrega: b.entrega,
    zona_id: b.zona_id, colonia: b.colonia, direccion: b.direccion, notas: b.notas, aviso_privacidad: b.aviso_privacidad,
    items: b.items, cotizacion: b.cotizacion,
  };
  const { datos, errores } = validarPedido(entrada);
  const p = { ...datos, aviso_privacidad: b.aviso_privacidad === true };
  if (p.tipo === "pastel" && p.cotizacion) {
    if (Number.isFinite(Number(b.precio_referencia)) && b.precio_referencia !== null && b.precio_referencia !== "" && Number(b.precio_referencia) >= 0) p.precio_referencia = Number(b.precio_referencia);
    // Diseño del catálogo ("<categoria>/<slug>") y fotos del cliente ya subidas con /api/referencias
    if (typeof b.diseno === "string" && /^[a-z0-9-]{1,80}\/[a-z0-9-]{1,120}$/.test(b.diseno)) p.diseno = b.diseno;
    const r = b.referencias;
    if (r && typeof r === "object" && !Array.isArray(r)) {
      p.referencias = { subida: texto(r.subida, 36), rutas: Array.isArray(r.rutas) ? r.rutas.slice(0, 4).map((x) => texto(x, 60)) : [] };
    }
  }
  return { p, errores };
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
  const { p, errores } = await limpiar(cuerpo);
  const campos = Object.keys(errores);
  if (campos.length) {
    // Mismo mensaje que muestra el formulario junto a cada campo; `campo` es el primero que hay que corregir
    const primero = campos[0];
    const m = mensajePedido(CODIGO_CAMPO[primero] || "datos_invalidos");
    return res.status(m.estado === 409 ? 422 : m.estado).json({
      ok: false, codigo: m.codigo, mensaje: errores[primero], campo: primero, errores,
    });
  }
  // Con fotos, /api/referencias ya hizo la verificación y entregó un pase para esa subida
  const conPase = !!(p.referencias && paseValido(cuerpo.pase, p.referencias.subida));
  if (!conPase && !(await verificarTurnstile(cuerpo.turnstile, ip, "pedido"))) return responder(res, "verificacion");

  let r;
  try {
    r = await sb("/rest/v1/rpc/crear_pedido_con_referencias", {
      metodo: "POST", clave: "secreta",
      cuerpo: { p, p_ip_hash: huella("ip", ip), p_telefono_hash: huella("tel", p.telefono) },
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
  // Aviso a la dueña (push y correo) y correo al cliente, a la vez. Nunca hacen fallar el pedido;
  // el resumen para la dueña no lleva teléfono ni dirección.
  const correoCliente = p.correo
    ? Promise.resolve().then(() => module.exports.avisarCliente(d.id, { clave: "recibido" }))
      .catch((e) => console.error("pedido: correo al cliente falló", e.message))
    : null;
  try {
    await module.exports.avisar({
      id: d.id, folio: d.folio, tipo: p.tipo, fecha: p.fecha, franja: p.franja, entrega: p.entrega,
      nombre: (p.nombre || "").trim().split(/\s+/)[0],
      resumen: p.tipo === "rebanadas" ? (p.items || []).map((i) => `${i.cantidad}× ${String(i.clave).replace(/-/g, " ")}`).join(", ")
        : [(p.cotizacion && p.cotizacion.resumen) || "Pastel personalizado", d.fotos ? `${d.fotos} foto${d.fotos === 1 ? "" : "s"} de referencia` : ""].filter(Boolean).join(" · "),
    });
  } catch (e) { console.error("pedido: aviso falló", e.message); }
  await correoCliente;
  return res.status(201).json({
    ok: true, folio: d.folio, token: d.token, seguimiento: `/pedido/${d.token}`,
    total: d.total, costo_envio: d.costo_envio, envio_por_cotizar: d.envio_por_cotizar, fotos: d.fotos || 0, diseno: d.diseno || null,
  });
};

module.exports.origenPermitido = origenPermitido;
module.exports.avisar = avisarPedidoNuevo; // las pruebas lo reemplazan para no mandar avisos reales
module.exports.avisarCliente = avisarCliente; // ídem (correo "Recibimos tu pedido")
