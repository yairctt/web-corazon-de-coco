// POST /api/referencias — entrega URLs firmadas para que el cliente suba sus fotos de referencia (máx. 3)
// al bucket PRIVADO "referencias". Nadie del público puede subir ni leer ese bucket directamente.
//
// 1. Solo POST con JSON pequeño y desde el propio sitio (cabecera Origin).
// 2. Cloudflare Turnstile.
// 3. Solo imágenes JPEG/WebP de hasta 3 MB (el bucket lo vuelve a exigir al subir).
// 4. Límites en Supabase (registrar_subida_referencias): 4 subidas por hora por conexión y un tope diario.
// Devuelve { subida, fotos: [{ ruta, url }], pase }. Las URLs de subida valen 2 horas (Supabase) y las fotos
// sin pedido se borran a las 24 h (/api/limpiar-referencias). Nunca registra datos personales.
const crypto = require("crypto");
const { sb, URL_SB, SECRETA } = require("./_lib/supabase");
const { origenPermitido, huella, ipDe, verificarTurnstile, crearPase } = require("./_lib/web");

const MAX_FOTOS = 3;
const MAX_BYTES_FOTO = 3 * 1024 * 1024;
const TIPOS = { "image/jpeg": "jpg", "image/webp": "webp" };
const MENSAJES = {
  origen: [403, "No se pudieron subir las fotos desde aquí."],
  datos_invalidos: [400, "Solo puedes subir hasta 3 fotos (JPG o WebP de máximo 3 MB)."],
  verificacion: [403, "No pudimos comprobar que no eres un robot. Intenta de nuevo."],
  limite_fotos: [429, "Recibimos varias fotos desde esta conexión. Espera un rato o mándalas por WhatsApp."],
  error: [500, "No pudimos preparar la subida de tus fotos. Intenta de nuevo o mándalas por WhatsApp."],
};
const responder = (res, codigo) => {
  const [estado, mensaje] = MENSAJES[codigo] || MENSAJES.error;
  return res.status(estado).json({ ok: false, codigo: MENSAJES[codigo] ? codigo : "error", mensaje });
};

/** [{ tipo, tamano }] válido o null. */
function archivosValidos(lista) {
  if (!Array.isArray(lista) || lista.length < 1 || lista.length > MAX_FOTOS) return null;
  const ok = lista.every((a) => a && typeof a === "object" && TIPOS[a.tipo] && Number.isInteger(a.tamano) && a.tamano > 0 && a.tamano <= MAX_BYTES_FOTO);
  return ok ? lista.map((a) => ({ tipo: a.tipo, tamano: a.tamano })) : null;
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, mensaje: "Método no permitido" });
  }
  if (!URL_SB() || !SECRETA() || !process.env.TURNSTILE_SECRET_KEY || !process.env.HASH_SALT) {
    console.error("referencias: faltan variables (SUPABASE_URL, SUPABASE_SECRET_KEY, TURNSTILE_SECRET_KEY o HASH_SALT)");
    return responder(res, "error");
  }
  if (!origenPermitido(req.headers.origin)) return responder(res, "origen");
  const cuerpo = req.body;
  if (!cuerpo || typeof cuerpo !== "object" || Array.isArray(cuerpo) || JSON.stringify(cuerpo).length > 4000) return responder(res, "datos_invalidos");
  const archivos = archivosValidos(cuerpo.archivos);
  if (!archivos) return responder(res, "datos_invalidos");

  const ip = ipDe(req);
  if (!(await verificarTurnstile(cuerpo.turnstile, ip, "referencias"))) return responder(res, "verificacion");

  const subida = crypto.randomUUID();
  const rutas = archivos.map((a, i) => `${subida}/${i + 1}.${TIPOS[a.tipo]}`);
  try {
    const r = await sb("/rest/v1/rpc/registrar_subida_referencias", {
      metodo: "POST", clave: "secreta", cuerpo: { p_subida: subida, p_rutas: rutas, p_ip_hash: huella("ip", ip) },
    });
    if (!r.ok) {
      const e = await r.json().catch(() => ({}));
      if (e.code === "P0001" && MENSAJES[e.message]) return responder(res, e.message);
      console.error(`referencias: error ${r.status} ${e.code || ""}`);
      return responder(res, "error");
    }
    const fotos = [];
    for (const ruta of rutas) {
      const f = await sb(`/storage/v1/object/upload/sign/referencias/${ruta}`, { metodo: "POST", clave: "secreta", cuerpo: {} });
      if (!f.ok) throw new Error(`Storage ${f.status}`);
      const d = await f.json();
      if (!d || typeof d.url !== "string") throw new Error("Storage sin URL");
      fotos.push({ ruta, url: `${URL_SB()}/storage/v1${d.url}` });
    }
    return res.status(201).json({ ok: true, subida, fotos, pase: crearPase(subida) });
  } catch (e) {
    console.error("referencias:", e.message);
    return responder(res, "error");
  }
};
