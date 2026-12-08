// Presentaciones y sabores: al elegir en los selectores, el botón de WhatsApp lleva la elección
// ("Hola, me interesa {producto} · {presentación} · {sabor}"). Página del producto y vista rápida del catálogo
// (product.js usa window.CDC_OPCIONES para pintar las opciones de la tarjeta abierta).
import { htmlOpciones, mensajeWhatsapp, eleccion, precioDesdeDe, textoPrecioDesde } from "./comun/presentaciones.mjs";

/** Actualiza el enlace de WhatsApp ([data-wa-opciones]) que acompaña a un bloque de opciones. */
function actualizar(bloque) {
  const caja = bloque.closest(".boutique-modal-body") || document;
  const enlace = caja.querySelector("[data-wa-opciones]");
  if (!enlace) return;
  const valor = (clave) => { const s = bloque.querySelector(`select[data-opcion="${clave}"]`); return s ? s.value : bloque.dataset[clave] || ""; };
  const texto = mensajeWhatsapp(bloque.dataset.nombre, { presentacion: valor("presentacion"), sabor: valor("sabor"), conOpciones: true });
  enlace.href = `https://wa.me/${window.WHATSAPP_NUMERO}?text=${encodeURIComponent(texto)}`;
}

document.addEventListener("change", (e) => {
  const sel = e.target.closest && e.target.closest("select[data-opcion]");
  const bloque = sel && sel.closest("[data-opciones]");
  if (bloque) actualizar(bloque);
});

window.CDC_OPCIONES = { htmlOpciones, mensajeWhatsapp, eleccion, precioDesdeDe, textoPrecioDesde, actualizar };
