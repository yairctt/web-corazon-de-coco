// WhatsApp del negocio (ajustes.whatsapp en Supabase) -> número para los enlaces wa.me.
// Un solo helper para el build, el sitio (también el seguimiento), el panel y los correos al cliente.
// Es CommonJS para que también lo puedan usar las funciones de /api con require(); el build y el
// navegador lo importan como módulo (esbuild y Node entienden module.exports).
//
// Regla: 10 dígitos (número de México) -> se antepone 52; para wa.me se usa 521 + 10 dígitos.
//   "2881409816" -> "5212881409816"   "522881409816" -> "5212881409816"   "5212881409816" -> igual

// Solo si ajustes no tiene un número utilizable (no debería pasar: la columna lo exige con CHECK)
const WHATSAPP_RESPALDO = "5212881409816";

/** Número para guardar en ajustes: 10 dígitos -> 52 + número; lo demás, solo dígitos. */
function numeroGuardado(v) {
  const d = String(v == null ? "" : v).replace(/\D/g, "");
  return d.length === 10 ? `52${d}` : d;
}

/** Número para wa.me (521 + 10 dígitos si es de México). */
function numeroWa(v) {
  let d = numeroGuardado(v);
  if (d.length === 12 && d.startsWith("52")) d = `521${d.slice(2)}`;
  return /^\d{11,15}$/.test(d) ? d : WHATSAPP_RESPALDO;
}

/** https://wa.me/<número>?text=<texto> (sin texto, solo el número). */
function enlaceWa(numero, texto) {
  return `https://wa.me/${numeroWa(numero)}${texto ? `?text=${encodeURIComponent(texto)}` : ""}`;
}

module.exports = { WHATSAPP_RESPALDO, numeroGuardado, numeroWa, enlaceWa };
