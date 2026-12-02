/**
 * en-vivo.js - Contenido que la dueña cambia desde el panel y se ve al instante (sin publicar el sitio).
 *
 * Al cargar cada página se leen de Supabase (clave pública de solo lectura, RLS):
 *   - ajustes: aviso de la barra superior (o el mensaje de "cerrado temporalmente") y horario de contacto;
 *   - rebanadas del día (solo en inicio): disponibilidad, precios, textos y fotos;
 *   - promociones vigentes (solo en inicio).
 * El HTML ya trae lo último que se publicó (pre-render del build). Si Supabase no responde, se queda así.
 * Solo se vuelve a dibujar lo que cambió (comparando una firma de los datos), para no mover la página.
 * Expone window.cdcSupabase (consultas) y el evento "cdc:ajustes" para el cotizador.
 */
import {
  esc, textoTopbar, htmlTarjetaRebanada, htmlSinRebanadas, hayRebanadasDisponibles,
  SUBTITULO_CON_REBANADAS, SUBTITULO_SIN_REBANADAS, htmlPromos, promoVigente, firmaRebanadas, firmaPromos,
} from "./comun/sitio.mjs";
import { lineasHorario } from "./comun/horario.mjs";

const meta = (n) => (document.querySelector(`meta[name="${n}"]`) || {}).content || "";
const URL_SB = meta("cdc-supabase-url").replace(/\/+$/, "");
const CLAVE = meta("cdc-supabase-clave");

/** GET a la API REST de Supabase con límite de tiempo. Devuelve null si falla. */
async function rest(ruta, { timeout = 5000, metodo = "GET", cuerpo } = {}) {
  if (!URL_SB || !CLAVE) return null;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(`${URL_SB}/rest/v1/${ruta}`, {
      method: metodo,
      headers: { apikey: CLAVE, Accept: "application/json", ...(cuerpo ? { "Content-Type": "application/json" } : {}) },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      signal: ctrl.signal,
    });
    return res.ok ? await res.json() : null;
  } catch (e) {
    return null;
  } finally {
    clearTimeout(t);
  }
}

const urlFoto = (ruta) => `${URL_SB}/storage/v1/object/public/fotos/${String(ruta).split("/").map(encodeURIComponent).join("/")}`;
window.cdcSupabase = { rest, urlFoto, disponible: !!(URL_SB && CLAVE) };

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
  window.cdcAjustes = ajustes;
  document.dispatchEvent(new CustomEvent("cdc:ajustes", { detail: ajustes }));
}

// ----------------------------------------------------------------------------- Rebanadas
function aplicarRebanadas(filas, whatsapp) {
  const grid = document.getElementById("gridAntojos");
  if (!grid) return;
  const items = filas.filter((r) => r.foto).map((r) => ({
    id: r.clave, nombre: r.nombre, descripcion: r.descripcion || "", precio: Number(r.precio),
    badge: r.etiqueta || null, esHot: !!r.resaltada, disponible: r.disponible !== false, imagen: r.foto,
  }));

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
    if (!hay && !caja.innerHTML.trim()) caja.innerHTML = htmlSinRebanadas(whatsapp);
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
    esInicio ? rest("rebanadas?select=clave,nombre,descripcion,precio,foto,etiqueta,resaltada,disponible,orden&order=orden.asc,nombre.asc") : null,
    seccionPromos ? rest("promociones?select=id,titulo,texto,foto,boton_texto,boton_url,inicio,fin,orden&order=orden.asc,inicio.asc") : null,
  ]);
  const aj = Array.isArray(ajustes) && ajustes[0];
  if (aj) aplicarAjustes(aj);
  if (Array.isArray(rebanadas)) aplicarRebanadas(rebanadas, (aj && aj.whatsapp) || "5212881409816");
  if (Array.isArray(promos)) aplicarPromos(promos);
  // Señal de que terminó (útil para pruebas y para revisar en el navegador): "ok" o "sin-datos"
  document.documentElement.dataset.cdcEnVivo = aj ? "ok" : "sin-datos";
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar);
else iniciar();
