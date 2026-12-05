// Utilidades de las funciones que recibe el sitio público (/api/pedido y /api/referencias):
// origen permitido, Cloudflare Turnstile, huellas HMAC y el "pase" que une la subida de fotos con el pedido.
const crypto = require("crypto");

const ORIGENES_FIJOS = ["https://www.corazondcoco.com", "https://corazondcoco.com"];

function origenPermitido(origen) {
  if (!origen) return false;
  if (ORIGENES_FIJOS.includes(origen)) return true;
  // Previews de Vercel de este proyecto y desarrollo local (nunca en producción)
  if (process.env.VERCEL_ENV !== "production") {
    const propios = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL].filter(Boolean).map((h) => `https://${h}`);
    if (propios.includes(origen)) return true;
    if (!process.env.VERCEL && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origen)) return true;
  }
  return false;
}

const huella = (tipo, valor) => crypto.createHmac("sha256", process.env.HASH_SALT).update(`${tipo}:${valor}`).digest("base64url");
const ipDe = (req) => String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || (req.socket && req.socket.remoteAddress) || "desconocida";

async function verificarTurnstile(token, ip, quien = "web") {
  if (!token || typeof token !== "string" || token.length > 2048) return false;
  const cuerpo = new URLSearchParams({ secret: process.env.TURNSTILE_SECRET_KEY, response: token, remoteip: ip });
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: cuerpo, signal: AbortSignal.timeout(8000) });
    const d = await r.json();
    return d.success === true;
  } catch (e) {
    console.error(`${quien}: Turnstile no respondió:`, e.message);
    return false;
  }
}

// Pase: /api/referencias ya comprobó Turnstile; con él, /api/pedido acepta el pedido de esas fotos sin pedir otra
// verificación (el token de Turnstile solo sirve una vez). Vale 20 minutos y solo para esa subida: la base de
// datos no deja usar las mismas fotos en dos pedidos.
const PASE_MS = 20 * 60 * 1000;
function crearPase(subida, ahora = Date.now()) {
  const vence = ahora + PASE_MS;
  return `${vence}.${huella("pase", `${subida}:${vence}`)}`;
}
function paseValido(pase, subida, ahora = Date.now()) {
  if (typeof pase !== "string" || typeof subida !== "string" || pase.length > 200) return false;
  const [vence, firma] = pase.split(".");
  if (!/^\d{13}$/.test(vence || "") || Number(vence) < ahora || Number(vence) > ahora + PASE_MS) return false;
  const esperada = Buffer.from(huella("pase", `${subida}:${vence}`));
  const recibida = Buffer.from(String(firma || ""));
  return esperada.length === recibida.length && crypto.timingSafeEqual(esperada, recibida);
}

module.exports = { origenPermitido, huella, ipDe, verificarTurnstile, crearPase, paseValido };
