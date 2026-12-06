// WhatsApp del negocio (ajustes.whatsapp en Supabase) -> número para los enlaces wa.me y el teléfono (tel:).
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

/** Dígitos para llamar (sin el 1 de WhatsApp): México -> 52 + 10 dígitos. */
function digitosTelefono(v) {
  const d = numeroWa(v);
  return d.length === 13 && d.startsWith("521") ? `52${d.slice(3)}` : d;
}

/** tel:+522881409816 */
const enlaceTel = (v) => `tel:+${digitosTelefono(v)}`;

/** Para mostrar: "+52 288 140 9816" (otros países: "+" y los dígitos). */
function telefonoVisible(v) {
  const d = digitosTelefono(v);
  const m = /^52(\d{3})(\d{3})(\d{4})$/.exec(d);
  return m ? `+52 ${m[1]} ${m[2]} ${m[3]}` : `+${d}`;
}

/** Solo los 10 dígitos con espacios ("288 140 9816"), para textos como la descripción de /contacto. */
const telefonoCorto = (v) => telefonoVisible(v).replace(/^\+52 /, "");

/** https://wa.me/<número>?text=<texto> (sin texto, solo el número). */
function enlaceWa(numero, texto) {
  return `https://wa.me/${numeroWa(numero)}${texto ? `?text=${encodeURIComponent(texto)}` : ""}`;
}

module.exports = { WHATSAPP_RESPALDO, numeroGuardado, numeroWa, enlaceWa, enlaceTel, telefonoVisible, telefonoCorto };
