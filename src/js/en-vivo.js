/**
 * en-vivo.js - Contenido que la dueña cambia desde el panel y se ve al instante (sin publicar el sitio).
 *
 * Al cargar cada página se leen de Supabase (clave pública de solo lectura, RLS):
 *   - ajustes: aviso de la barra superior (o el mensaje de "cerrado temporalmente") y horario de contacto;
 *   - rebanadas del día (solo en inicio): las que están en el menú, disponibilidad, precios, textos y fotos;
 *   - promociones vigentes (solo en inicio).
 * El HTML ya trae lo último que se publicó (pre-render del build). Si Supabase no responde, se queda así.
 * Solo se vuelve a dibujar lo que cambió (comparando una firma de los datos), para no mover la página.
 * Expone window.cdcSupabase (consultas) y el evento "cdc:ajustes" para el cotizador.
 */
import {
  esc, textoTopbar, htmlTarjetaRebanada, htmlSinRebanadas, hayRebanadasDisponibles,
  SUBTITULO_CON_REBANADAS, SUBTITULO_SIN_REBANADAS, htmlPromos, promoVigente, firmaRebanadas, firmaPromos,
  rebanadaPublica, rebanadasVisibles, COLUMNAS_REBANADA_PUBLICA, textoMetodosPago,
} from "./comun/sitio.mjs";
import { lineasHorario } from "./comun/horario.mjs";
import { rest, urlFoto, supabaseDisponible } from "./comun/supabase.mjs";
import { numeroWa, enlaceTel, telefonoVisible } from "./comun/whatsapp.cjs";

window.cdcSupabase = { rest, urlFoto, disponible: supabaseDisponible };

// ----------------------------------------------------------------------------- Ajustes
function aplicarAjustes(ajustes) {
  const aviso = document.querySelector('[data-cdc="aviso-topbar"]');
  const texto = textoTopbar(ajustes);
  if (aviso && texto && aviso.textContent.trim() !== texto) aviso.textContent = texto;

  const horario = document.querySelector('[data-cdc="horario"]');
  if (horario) {
    const html = lineasHorario(ajustes.horario).map(esc).join("<br>");
    if (html && horario.innerHTML !== html) horario.innerHTML = html;
  }
  // Formas de pago (/contacto): sin métodos, la fila se oculta
  const pago = document.querySelector('[data-cdc="formas-pago"]');
  if (pago) {
    const metodos = textoMetodosPago(ajustes.metodos_pago);
    if (pago.textContent !== metodos) pago.textContent = metodos;
    pago.closest('[data-cdc="formas-pago-item"]').hidden = !metodos;
  }

  // WhatsApp del negocio: si cambió en Ajustes después del último build, se corrigen todos los enlaces wa.me
  const wa = numeroWa(ajustes.whatsapp);
  if (wa !== window.WHATSAPP_NUMERO) {
    window.WHATSAPP_NUMERO = wa;
    document.querySelectorAll('a[href^="https://wa.me/"]').forEach((a) => { a.href = a.href.replace(/^https:\/\/wa\.me\/\d+/, `https://wa.me/${wa}`); });
    // El teléfono (tel:) es el mismo número
    document.querySelectorAll('a[data-cdc="telefono"]').forEach((a) => { a.href = enlaceTel(ajustes.whatsapp); });
    document.querySelectorAll('[data-cdc="telefono-texto"]').forEach((s) => { s.textContent = telefonoVisible(ajustes.whatsapp); });
  }
  window.cdcAjustes = ajustes;
  document.dispatchEvent(new CustomEvent("cdc:ajustes", { detail: ajustes }));
}

// ----------------------------------------------------------------------------- Rebanadas
function aplicarRebanadas(filas, whatsapp, dias) {
  const grid = document.getElementById("gridAntojos");
  if (!grid) return;
  const items = filas.filter((r) => r.foto).map(rebanadaPublica);

  if (firmaRebanadas(items) !== grid.dataset.firma) {
    // Se reutilizan las fotos ya cargadas (mismo archivo) para no volver a descargarlas ni parpadear
    const previas = new Map();
    grid.querySelectorAll("[data-antojo-id]").forEach((card) => {
      const marco = card.querySelector(".pastry-circle-frame");
      if (marco && marco.firstElementChild) previas.set(card.dataset.foto, { nodo: marco.firstElementChild, estable: card.dataset.imagen });
    });
    grid.innerHTML = items.map((it) => {
      const previa = previas.get(it.imagen);
      it.imagenEstable = previa ? previa.estable : urlFoto(it.imagen);
      const foto = previa ? `<span data-foto-slot="${esc(it.imagen)}"></span>`
        : `<img src="${esc(urlFoto(it.imagen))}" alt="${esc(it.nombre)}" width="500" height="500" loading="lazy" decoding="async">`;
      return htmlTarjetaRebanada(it, foto);
    }).join("");
    grid.querySelectorAll("[data-foto-slot]").forEach((slot) => {
      const previa = previas.get(slot.dataset.fotoSlot);
      if (previa) {
        // si dos tarjetas usan la misma foto, la segunda recibe una copia
        slot.replaceWith(previa.nodo.isConnected ? previa.nodo.cloneNode(true) : previa.nodo);
      }
    });
    grid.dataset.firma = firmaRebanadas(items);
    if (typeof window.recargarCatalogoAntojos === "function") window.recargarCatalogoAntojos();
  }

  // Sin rebanadas disponibles: cambia el subtítulo (misma altura) y aparece la invitación debajo de la grilla
  const hay = hayRebanadasDisponibles(items);
  const subtitulo = document.querySelector('[data-cdc="subtitulo-rebanadas"]');
  const deseado = hay ? SUBTITULO_CON_REBANADAS : SUBTITULO_SIN_REBANADAS;
  if (subtitulo && subtitulo.textContent.trim() !== deseado) subtitulo.textContent = deseado;
  const caja = document.querySelector('[data-cdc="sin-rebanadas"]');
  if (caja) {
    if (hay && caja.innerHTML.trim()) caja.innerHTML = "";
    if (!hay && !caja.innerHTML.trim()) caja.innerHTML = htmlSinRebanadas(whatsapp, dias);
  }
}

// ----------------------------------------------------------------------------- Promociones
function filtrarPromosPorFecha(seccion) {
  // Aunque no haya conexión, una promo vencida o que aún no empieza no se muestra
  let visibles = 0;
  seccion.querySelectorAll(".promo-card").forEach((card) => {
    const vigente = promoVigente({ inicio: card.dataset.inicio, fin: card.dataset.fin });
    card.hidden = !vigente;
    if (vigente) visibles++;
  });
  seccion.hidden = visibles === 0;
}

function aplicarPromos(promos) {
  const seccion = document.querySelector('[data-cdc="promos"]');
  const lista = seccion && seccion.querySelector('[data-cdc="promos-lista"]');
  if (!lista) return;
  const vigentes = promos.filter((p) => promoVigente(p));
  if (firmaPromos(vigentes) !== seccion.dataset.firma) {
    lista.innerHTML = htmlPromos(vigentes, (p) =>
      `<img src="${esc(urlFoto(p.foto))}" alt="${esc(p.titulo)}" loading="lazy" decoding="async">`);
    seccion.dataset.firma = firmaPromos(vigentes);
  }
  filtrarPromosPorFecha(seccion);
}

// ----------------------------------------------------------------------------- Arranque
async function iniciar() {
  const seccionPromos = document.querySelector('[data-cdc="promos"]');
  if (seccionPromos) filtrarPromosPorFecha(seccionPromos);

  const esInicio = !!document.getElementById("gridAntojos");
  const [ajustes, rebanadas, promos] = await Promise.all([
    rest("ajustes?select=*&id=eq.1"),
    esInicio ? rest(`rebanadas?select=${COLUMNAS_REBANADA_PUBLICA}&order=orden.asc,nombre.asc`) : null,
    seccionPromos ? rest("promociones?select=id,titulo,texto,foto,boton_texto,boton_url,inicio,fin,orden&order=orden.asc,inicio.asc") : null,
  ]);
  const aj = Array.isArray(ajustes) && ajustes[0];
  if (aj) aplicarAjustes(aj);
  if (Array.isArray(rebanadas)) aplicarRebanadas(rebanadasVisibles(rebanadas, aj), window.WHATSAPP_NUMERO, aj && Number.isInteger(aj.dias_anticipacion) ? aj.dias_anticipacion : 3);
  if (Array.isArray(promos)) aplicarPromos(promos);
  // Señal de que terminó (útil para pruebas y para revisar en el navegador): "ok" o "sin-datos"
  document.documentElement.dataset.cdcEnVivo = aj ? "ok" : "sin-datos";
}

// El HTML pre-renderizado se pinta primero: la consulta a Supabase espera al evento load
// y a un momento libre del navegador, para no competir con fuentes, CSS ni la imagen principal (LCP).
function cuandoEsteLibre() {
  if ("requestIdleCallback" in window) requestIdleCallback(iniciar, { timeout: 2000 });
  else setTimeout(iniciar, 200);
}
if (document.readyState === "complete") cuandoEsteLibre();
else window.addEventListener("load", cuandoEsteLibre, { once: true });
