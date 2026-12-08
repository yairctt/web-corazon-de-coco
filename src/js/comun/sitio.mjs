// Plantillas compartidas entre el build (pre-render) y el sitio en vivo (src/js/en-vivo.js).
// Cualquier cambio aquí se ve igual en el HTML estático y en lo que se dibuja con datos frescos.
import { enlaceWa } from "./whatsapp.cjs";

export const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
/** "2027-01-05" -> "5 de enero" */
export const fechaCorta = (iso) => { const [, m, d] = String(iso).split("-").map(Number); return `${d} de ${MESES[m - 1]}`; };

// ----------------------------------------------------------------------------- Barra superior
/** Texto de la barra superior: el aviso normal o, si está cerrado temporalmente, el mensaje de cierre. */
/** "Desde $450" / "Desde $1,250.50" (MXN, sin decimales si son .00). Vacío si no hay precio. */
export function textoPrecioDesde(valor) {
  if (valor === null || valor === undefined || valor === "") return "";
  const n = Number(valor);
  if (!Number.isFinite(n) || n < 0) return "";
  const dec = Number.isInteger(n) ? 0 : 2;
  return `Desde $${n.toLocaleString("es-MX", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
}

export function textoTopbar(ajustes) {
  if (ajustes && ajustes.cerrado) {
    const msg = (ajustes.cerrado_mensaje || "Por ahora no estamos tomando pedidos").trim();
    return ajustes.cerrado_hasta ? `${msg} · Regresamos el ${fechaCorta(ajustes.cerrado_hasta)}` : msg;
  }
  return (ajustes && ajustes.aviso_topbar) || "";
}

// ----------------------------------------------------------------------------- Días de anticipación (Ajustes)
/** 1 -> "1 día", 3 -> "3 días" */
export const textoDias = (n) => `${n} ${n === 1 ? "día" : "días"}`;
/** Nota de las páginas de producto: "Pedidos con 3 días de anticipación." */
export const fraseAnticipacion = (n) => (n > 0 ? `Pedidos con ${textoDias(n)} de anticipación.` : "Recibimos pedidos para el mismo día.");
/** Título del paso de la fecha en /disenar (el cotizador lo actualiza en vivo). */
export const tituloFechaEvento = (n) => (n > 0 ? `Fecha de tu evento (mínimo ${textoDias(n)} de anticipación)` : "Fecha de tu evento");

// ----------------------------------------------------------------------------- Formas de pago
/**
 * ["Efectivo", "Transferencia", "Tarjeta"] -> "Efectivo, transferencia y tarjeta" ("" si no hay).
 * En estilo oración: solo el primero con mayúscula (las siglas, como SPEI, se quedan igual).
 */
export function textoMetodosPago(metodos) {
  const lista = (Array.isArray(metodos) ? metodos : []).map((m) => String(m || "").trim()).filter(Boolean)
    .map((m, i) => (i ? m.replace(/^(\p{Lu})(?=\p{Ll})/u, (l) => l.toLowerCase()) : m));
  if (lista.length < 2) return lista[0] || "";
  return `${lista.slice(0, -1).join(", ")} y ${lista[lista.length - 1]}`;
}

// ----------------------------------------------------------------------------- Rebanadas
/**
 * Tarjeta de una rebanada.
 * item: { id, nombre, descripcion, precio, badge, esHot, disponible, imagen (ruta en el bucket), imagenEstable }
 * fotoHtml: el <picture>/<img> de la foto (el build pone un <picture> optimizado; en vivo se reutiliza el existente)
 */
export function htmlTarjetaRebanada(item, fotoHtml) {
  const disponible = item.disponible !== false;
  const badgeClass = item.esHot ? "rebanada-badge hot" : "rebanada-badge";
  const overlay = disponible ? "" : `
      <div style="position: absolute; inset: 0; background: rgba(255,255,255,0.88); border-radius: 20px; z-index: 10; display: flex; flex-direction: column; align-items: center; justify-content: center; backdrop-filter: blur(2px);">
        <span style="background: #2E4057; color: #FFF; font-weight: 700; font-size: 0.8rem; padding: 5px 14px; border-radius: 999px; text-transform: uppercase; letter-spacing: 0.5px;">Agotado por hoy</span>
        <p style="color: #666; font-size: 0.78rem; margin-top: 5px; margin-bottom: 0;">Horneamos más pronto</p>
      </div>`;
  const id = esc(item.id);
  return `
      <div class="col-6 col-md-4 col-lg-3 mb-3 d-flex rebanada-col">
        <div class="rebanada-card w-100 ${disponible ? "" : "rebanada-agotada"}" style="position: relative;" data-antojo-id="${id}" data-nombre="${esc(item.nombre)}" data-precio="${esc(item.precio)}" data-imagen="${esc(item.imagenEstable || "")}" data-foto="${esc(item.imagen || "")}">
          ${overlay}
          <span class="${badgeClass}">${esc(item.badge || "Del día")}</span>

          <div class="pastry-circle-frame compact">
            ${fotoHtml}
          </div>

          <div class="rebanada-info">
            <h3 class="rebanada-name">${esc(item.nombre)}</h3>
            <p class="rebanada-desc">${esc(item.descripcion)}</p>
          </div>

          <div class="rebanada-footer">
            <div class="rebanada-price-row">
              <div class="rebanada-price">$${esc(item.precio)} <span>MXN</span></div>
              ${disponible ? `
                <div class="qty-control" id="qty-wrapper-${id}">
                  <button type="button" class="qty-btn" data-accion="cantidad-tarjeta" data-id="${id}" data-delta="-1" aria-label="Disminuir">-</button>
                  <span class="qty-val" id="qty-val-${id}">1</span>
                  <button type="button" class="qty-btn" data-accion="cantidad-tarjeta" data-id="${id}" data-delta="1" aria-label="Aumentar">+</button>
                </div>` : `<span style="font-size: 0.85rem; color: #888; font-weight: 600;">Agotado</span>`}
            </div>
            ${disponible ? `
              <button type="button" class="btn-add-antojo" data-accion="agregar-tarjeta" data-id="${id}">
                <i class="fa fa-shopping-basket"></i> Agregar a mi pedido
              </button>` : `
              <button type="button" class="btn-add-antojo" disabled style="opacity: 0.5; cursor: not-allowed; background: #999;">
                No disponible hoy
              </button>`}
          </div>
        </div>
      </div>`;
}

/**
 * Fila pública de Supabase -> datos de la tarjeta (la usan el build y el sitio en vivo).
 * El inventario solo llega como `nivel`: disponible | ultimas (2 o menos) | agotado. Nunca el número de piezas.
 */
export function rebanadaPublica(r) {
  const nivel = r.nivel || "disponible";
  const ultimas = nivel === "ultimas";
  return {
    id: r.clave, nombre: r.nombre, descripcion: r.descripcion || "", precio: Number(r.precio), imagen: r.foto,
    badge: ultimas ? "¡Últimas piezas!" : r.etiqueta || null, esHot: ultimas || !!r.resaltada, disponible: nivel !== "agotado",
  };
}
/**
 * Rebanadas que se muestran en el sitio: solo las que están "En el menú hoy" (disponible) y, si la dueña lo eligió
 * en Ajustes, no las agotadas. La base de datos ya filtra igual (RLS); esto es la misma regla en el navegador.
 */
export function rebanadasVisibles(filas, ajustes) {
  const ocultarAgotadas = !!(ajustes && ajustes.ocultar_rebanadas_agotadas);
  return (filas || []).filter((r) => r.disponible !== false && !(ocultarAgotadas && r.nivel === "agotado"));
}
export const COLUMNAS_REBANADA_PUBLICA = "clave,nombre,descripcion,precio,foto,etiqueta,resaltada,disponible,nivel,orden";

export const SUBTITULO_REBANADAS = "Elige tus favoritas y pide directo a WhatsApp.";

/**
 * Estado de las rebanadas de hoy en Inicio:
 *   "hay"      al menos una se puede pedir (la sección se ve como siempre);
 *   "agotadas" las del menú ya se acabaron (se ven como "Agotado", o están ocultas por el ajuste);
 *   "ninguna"  no hay rebanadas en el menú.
 * hayAgotadasOcultas: lo que responde rebanadas_agotadas_hoy() (o, si no respondió, una aproximación).
 */
export function estadoRebanadas(antojos, hayAgotadasOcultas = false) {
  if (antojos.some((a) => a.disponible !== false)) return "hay";
  return antojos.length || hayAgotadasOcultas ? "agotadas" : "ninguna";
}

/** Franja compacta que reemplaza la sección de rebanadas cuando no hay ninguna disponible. */
export function htmlSinRebanadas(estado, whatsapp) {
  const titulo = estado === "ninguna" ? "Hoy no hay rebanadas" : "Hoy ya se acabaron las rebanadas";
  const wa = enlaceWa(whatsapp, "¡Hola! Me gustaría apartar rebanadas para mañana. ¿Cuáles va a haber?");
  return `
      <div class="franja-sin-rebanadas" data-estado="${estado}">
        <div class="franja-sin-rebanadas-icono" aria-hidden="true"><i class="fa fa-birthday-cake"></i></div>
        <div class="franja-sin-rebanadas-cuerpo">
          <h2 class="franja-sin-rebanadas-titulo">${titulo}</h2>
          <p class="franja-sin-rebanadas-texto">Aparta las de mañana <a href="${esc(wa)}" target="_blank" rel="noopener" data-wa-origen="sin-rebanadas">por WhatsApp <i class="fa fa-whatsapp"></i></a></p>
        </div>
        <div class="franja-sin-rebanadas-acciones">
          <a href="/catalogo" class="btn-outline-custom btn-sobre-blanco">Ver catálogo</a>
          <a href="/disenar" class="btn-primary-custom">Pide tu pastel</a>
        </div>
      </div>`;
}

// ----------------------------------------------------------------------------- Promociones
/** ¿La promo está vigente en este momento? (además de lo que filtra la base de datos) */
export const promoVigente = (p, ahora = Date.now()) =>
  (!p.inicio || Date.parse(p.inicio) <= ahora) && (!p.fin || Date.parse(p.fin) > ahora);

/** Lista de promociones. fotoHtml(promo) devuelve el HTML de su foto (o "" si no tiene). */
export function htmlPromos(promos, fotoHtml) {
  return promos.map((p) => {
    const foto = p.foto ? fotoHtml(p) : "";
    const boton = p.boton_texto && p.boton_url
      ? `<a href="${esc(p.boton_url)}" class="btn-primary-custom promo-boton"${/^https?:/i.test(p.boton_url) ? ' target="_blank" rel="noopener"' : ""}>${esc(p.boton_texto)}</a>`
      : "";
    return `
        <article class="promo-card${foto ? "" : " sin-foto"}" data-promo-id="${esc(p.id)}" data-inicio="${esc(p.inicio || "")}" data-fin="${esc(p.fin || "")}">
          ${foto ? `<div class="promo-foto">${foto}</div>` : ""}
          <div class="promo-cuerpo">
            <span class="promo-kicker">Promoción</span>
            <h2 class="promo-titulo">${esc(p.titulo)}</h2>
            ${p.texto ? `<p class="promo-texto">${esc(p.texto)}</p>` : ""}
            ${boton}
          </div>
        </article>`;
  }).join("");
}

// ----------------------------------------------------------------------------- Firmas
// Hash corto de los datos que se ven. El build lo guarda en el HTML (data-firma) y el sitio en vivo
// calcula el mismo con los datos frescos: si coinciden, no se vuelve a dibujar nada.
function hashTexto(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
export const firmaRebanadas = (antojos) => hashTexto(JSON.stringify(antojos.map((a) =>
  [a.id, a.nombre, a.descripcion || "", Number(a.precio), a.badge || null, !!a.esHot, a.disponible !== false, a.imagen || ""])));
export const firmaPromos = (promos) => hashTexto(JSON.stringify(promos.map((p) =>
  [p.id, p.titulo, p.texto || "", p.foto || "", p.boton_texto || "", p.boton_url || "", p.inicio || "", p.fin || ""])));
