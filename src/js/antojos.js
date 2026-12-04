/**
 * ==========================================================================
 * CORAZÓN DE COCO - MOTOR DE REBANADAS & BANDEJA DE ANTOJOS (FASE 2)
 * Mobile-First, sin stickers/emojis.
 * ==========================================================================
 */
import { LIMITES } from "./comun/validacion.mjs";

// Máximo de piezas por rebanada (mismo límite que valida el servidor; el inventario lo revisa al enviar)
const MAX_PIEZAS = LIMITES.cantidad;
const piezasValidas = (n) => Math.max(0, Math.min(MAX_PIEZAS, Math.floor(Number(n)) || 0));

const WHATSAPP_PHONE = "5212881409816";

let catalogoAntojos = [];
let bandejaAntojos = {};

// Corrige rutas antiguas guardadas en localStorage: .png -> .webp y relativas -> absolutas
function migrarRutaImagen(ruta) {
  if (typeof ruta !== "string") return ruta;
  return ruta.replace(/^\/?(images\/[^/]+)\.png$/, "/$1.webp").replace(/^images\//, "/images/");
}

// Las rebanadas del día vienen pre-renderizadas en el HTML (data/antojos.json -> build).
// Se leen de los atributos data-* de cada tarjeta. Se borra el catálogo que guardaba el panel admin anterior.
function cargarCatalogoAntojos() {
  catalogoAntojos = [...document.querySelectorAll("[data-antojo-id]")].map(card => ({
    id: card.dataset.antojoId,
    nombre: card.dataset.nombre,
    precio: Number(card.dataset.precio),
    imagen: card.dataset.imagen,
    disponible: !card.classList.contains("rebanada-agotada")
  }));
  try { localStorage.removeItem("corazon_catalogo_antojos_v2"); } catch (e) {}
}
// en-vivo.js la llama cuando vuelve a dibujar las tarjetas con datos frescos
window.recargarCatalogoAntojos = cargarCatalogoAntojos;

function cargarBandejaStorage() {
  try {
    const guardado = localStorage.getItem("corazon_bandeja_antojos");
    if (guardado) {
      bandejaAntojos = JSON.parse(guardado) || {};
      Object.entries(bandejaAntojos).forEach(([id, item]) => {
        item.imagen = migrarRutaImagen(item.imagen);
        item.qty = piezasValidas(item.qty); // enteros de 1 a 20 (lo guardado antes podía pasarse)
        if (!item.qty) delete bandejaAntojos[id];
      });
    }
  } catch (e) {
    bandejaAntojos = {};
  }
}

function guardarBandejaStorage() {
  try {
    localStorage.setItem("corazon_bandeja_antojos", JSON.stringify(bandejaAntojos));
  } catch (e) {
    console.error("Error guardando bandeja", e);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  cargarCatalogoAntojos();
  cargarBandejaStorage();
  crearElementosBandejaEnDOM();
  actualizarUIBandeja();

});

window.cambiarQtyCard = function(id, delta) {
  const span = document.getElementById(`qty-val-${id}`);
  if (!span) return;
  let val = parseInt(span.textContent) || 1;
  val = Math.max(1, Math.min(MAX_PIEZAS, val + delta));
  span.textContent = val;
};

window.agregarAlCarritoCard = function(id) {
  const item = catalogoAntojos.find(p => p.id === id);
  if (!item || item.disponible === false) return;

  const span = document.getElementById(`qty-val-${id}`);
  const qtyToAdd = span ? parseInt(span.textContent) || 1 : 1;

  if (bandejaAntojos[id]) {
    if (bandejaAntojos[id].qty >= MAX_PIEZAS) {
      mostrarToastConfirmacion(`Puedes pedir hasta ${MAX_PIEZAS} de cada rebanada`);
      return;
    }
    bandejaAntojos[id].qty = piezasValidas(bandejaAntojos[id].qty + qtyToAdd);
  } else {
    bandejaAntojos[id] = {
      id: item.id,
      nombre: item.nombre,
      precio: item.precio,
      imagen: item.imagen,
      qty: piezasValidas(qtyToAdd) || 1
    };
  }

  guardarBandejaStorage();
  actualizarUIBandeja();

  if (span) span.textContent = 1;
  mostrarToastConfirmacion(`${qtyToAdd}x ${item.nombre} agregado`);
};

function crearElementosBandejaEnDOM() {
  if (document.getElementById("bandejaSticky")) return;

  const html = `
    <!-- Bandeja Flotante Sticky -->
    <div id="bandejaSticky" class="bandeja-antojos-sticky">
      <div class="bandeja-badge-count">
        <i class="fa fa-shopping-basket"></i>
        <span id="bandejaNumBubble" class="bandeja-num-bubble">0</span>
      </div>
      <div class="bandeja-info-resumen">
        <span class="bandeja-titulo">Tu Bandeja</span>
        <span id="bandejaTotalPrecio" class="bandeja-total-precio">$0 MXN</span>
      </div>
      <button type="button" class="bandeja-btn-abrir" data-accion="abrir-bandeja">
        Ver Pedido <i class="fa fa-chevron-right"></i>
      </button>
    </div>

    <!-- Modal Cajita de Antojos Desplegable -->
    <div id="cajitaModalOverlay" class="cajita-modal-overlay">
      <div class="cajita-modal-panel">
        <div class="cajita-header">
          <div class="cajita-header-title">
            <i class="fa fa-shopping-basket" style="color: var(--c-brand-dark); font-size: 1.3rem;"></i>
            <h4>Tu Selección de Postres</h4>
          </div>
          <button type="button" class="cajita-close-btn" data-accion="cerrar-bandeja">&times;</button>
        </div>

        <div id="cajitaBody" class="cajita-body"></div>

        <div class="cajita-footer">
          <div class="cajita-total-row">
            <span class="cajita-total-label">Total a pagar:</span>
            <span id="cajitaModalTotal" class="cajita-total-val">$0 MXN</span>
          </div>
          <button type="button" id="btnHacerPedidoCajita" class="btn-pedir-cajita" data-accion="hacer-pedido-rebanadas">
            <i class="fa fa-check"></i> Hacer pedido
          </button>
          <a id="btnPedirWhatsappCajita" href="#" target="_blank" rel="noopener" class="btn-pedir-cajita-wa secundario" data-wa-origen="bandeja">
            <i class="fa fa-whatsapp" style="font-size: 1.15rem;"></i> Pedir por WhatsApp
          </a>
        </div>
      </div>
    </div>

    <!-- Toast Notification al agregar -->
    <div id="antojoToast" class="antojo-toast-notification"></div>
  `;

  document.body.insertAdjacentHTML("beforeend", html);

  const overlay = document.getElementById("cajitaModalOverlay");
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) cerrarModalCajita();
  });
  // Prevenir arrastre del fondo en pantallas táctiles al tocar el backdrop
  overlay.addEventListener("touchmove", (e) => {
    if (e.target === overlay) e.preventDefault();
  }, { passive: false });
}

function actualizarUIBandeja() {
  const sticky = document.getElementById("bandejaSticky");
  const bubble = document.getElementById("bandejaNumBubble");
  const totalLabel = document.getElementById("bandejaTotalPrecio");
  if (!sticky || !bubble || !totalLabel) return;

  const items = Object.values(bandejaAntojos);
  const totalPiezas = items.reduce((acc, curr) => acc + curr.qty, 0);
  const totalMonto = items.reduce((acc, curr) => acc + (curr.precio * curr.qty), 0);

  bubble.textContent = totalPiezas;
  totalLabel.textContent = `$${totalMonto} MXN`;

  document.querySelectorAll(".header-cart-badge").forEach(badge => {
    badge.textContent = totalPiezas;
    if (totalPiezas > 0) {
      badge.classList.remove("d-none");
    } else {
      badge.classList.add("d-none");
    }
  });

  // Resaltar visualmente la pestaña Bandeja en la barra inferior móvil
  document.querySelectorAll(".app-bottom-nav-item.nav-item-bandeja").forEach(tab => {
    if (totalPiezas > 0) {
      tab.classList.add("has-items");
    } else {
      tab.classList.remove("has-items");
    }
  });

  if (totalPiezas === 0) {
    cerrarModalCajita();
  }

  renderizarCajitaModal(items, totalMonto);
}

function renderizarCajitaModal(items, totalMonto) {
  const body = document.getElementById("cajitaBody");
  const totalVal = document.getElementById("cajitaModalTotal");
  const btnWa = document.getElementById("btnPedirWhatsappCajita");
  if (!body || !totalVal || !btnWa) return;

  totalVal.textContent = `$${totalMonto} MXN`;

  if (items.length === 0) {
    body.innerHTML = `
      <div style="text-align: center; padding: 36px 15px;">
        <i class="fa fa-shopping-basket" style="font-size: 2.8rem; color: #D6C7BE; margin-bottom: 14px;"></i>
        <h5 style="color: var(--c-brand-dark, #2E4057); font-weight: 700; margin-bottom: 8px;">Tu bandeja está vacía</h5>
        <p style="color: #777; font-size: 0.92rem; margin-bottom: 18px;">Agrega una o más rebanadas frescas para continuar con tu pedido.</p>
        <a href="/#antojos" data-accion="cerrar-bandeja" class="btn-primary-custom" style="font-size: 0.88rem; padding: 9px 22px; text-decoration: none;">
          <i class="fa fa-cutlery mr-1"></i> Ver Rebanadas de Hoy
        </a>
      </div>
    `;
    btnWa.style.display = "none";
    const btnPedido = document.getElementById("btnHacerPedidoCajita");
    if (btnPedido) btnPedido.style.display = "none";
    return;
  }

  btnWa.style.display = "flex";
  const btnPedido = document.getElementById("btnHacerPedidoCajita");
  if (btnPedido) btnPedido.style.display = "flex";

  body.innerHTML = items.map(item => `
    <div class="cajita-item-row">
      <img src="${item.imagen}" alt="${item.nombre}" class="cajita-item-img" width="500" height="500" loading="lazy">
      <div class="cajita-item-det">
        <div class="cajita-item-nombre">${item.nombre}</div>
        <div class="cajita-item-precio">$${item.precio} c/u &bull; Subtotal: $${item.precio * item.qty}</div>
      </div>
      <div class="qty-control">
        <button type="button" class="qty-btn" data-accion="cantidad-bandeja" data-id="${item.id}" data-delta="-1">-</button>
        <span class="qty-val">${item.qty}</span>
        <button type="button" class="qty-btn" data-accion="cantidad-bandeja" data-id="${item.id}" data-delta="1">+</button>
      </div>
      <button type="button" class="cajita-item-del" data-accion="quitar-bandeja" data-id="${item.id}" title="Quitar">
        <i class="fa fa-trash-o"></i>
      </button>
    </div>
  `).join("");

  // Mensaje estructurado y limpio sin stickers
  let textoWA = `Hola Corazón de Coco. Me gustaría realizar el siguiente pedido:\n\n`;
  items.forEach(it => {
    textoWA += `• ${it.qty}x ${it.nombre} ($${it.precio * it.qty} MXN)\n`;
  });
  textoWA += `\nTotal: $${totalMonto} MXN\n`;
  textoWA += `¿Qué día tienen disponibilidad? Gracias.`;
  textoWA += `\n(vía web - bandeja)`;

  btnWa.href = `https://wa.me/${WHATSAPP_PHONE}?text=${encodeURIComponent(textoWA)}`;
}

window.modificarItemBandeja = function(id, delta) {
  if (!bandejaAntojos[id]) return;
  if (delta > 0 && bandejaAntojos[id].qty >= MAX_PIEZAS) {
    mostrarToastConfirmacion(`Puedes pedir hasta ${MAX_PIEZAS} de cada rebanada`);
    return;
  }
  bandejaAntojos[id].qty = piezasValidas(bandejaAntojos[id].qty + delta);
  if (bandejaAntojos[id].qty <= 0) {
    delete bandejaAntojos[id];
  }
  guardarBandejaStorage();
  actualizarUIBandeja();
};

window.eliminarItemBandeja = function(id) {
  delete bandejaAntojos[id];
  guardarBandejaStorage();
  actualizarUIBandeja();
};

window.abrirModalCajita = function() {
  const overlay = document.getElementById("cajitaModalOverlay");
  if (overlay) overlay.classList.add("open");
  if (typeof window.lockBodyScroll === "function") {
    window.lockBodyScroll();
  } else {
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
  }
};

window.cerrarModalCajita = function() {
  const overlay = document.getElementById("cajitaModalOverlay");
  if (overlay) overlay.classList.remove("open");
  if (typeof window.unlockBodyScroll === "function") {
    window.unlockBodyScroll();
  } else {
    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
  }
};

let toastTimeout = null;

function mostrarToastConfirmacion(mensaje) {
  const toast = document.getElementById("antojoToast");
  if (!toast) return;
  toast.innerHTML = `<i class="fa fa-check-circle" style="color: var(--c-brand-primary, #e8c4b0); font-size: 1.05rem;"></i> <span>${mensaje}</span>`;
  toast.classList.add("active");

  if (toastTimeout) {
    clearTimeout(toastTimeout);
  }

  toastTimeout = setTimeout(() => {
    toast.classList.remove("active");
  }, 2200);
}

// Aviso breve reutilizable desde otros scripts (p. ej. "Enlace copiado" al compartir)
window.mostrarToast = mostrarToastConfirmacion;

// Abre el formulario de pedido con lo que hay en la bandeja (si no carga, queda WhatsApp)
let pidiendo = false;
window.cdcPedirRebanadas = function() {
  const items = Object.values(bandejaAntojos).map(it => ({ clave: it.id, nombre: it.nombre, precio: it.precio, cantidad: it.qty }));
  if (!items.length || pidiendo) return; // sin doble toque mientras se abre el formulario
  pidiendo = true;
  const wa = document.getElementById("btnPedirWhatsappCajita");
  cerrarModalCajita();
  window.cdcCargarPedido().finally(() => { pidiendo = false; }).then(p => p.abrir({
    tipo: "rebanadas", items, whatsappHref: wa ? wa.href : "",
    alTerminar: () => { bandejaAntojos = {}; guardarBandejaStorage(); actualizarUIBandeja(); },
  })).catch(() => {
    if (wa) window.open(wa.href, "_blank", "noopener");
  });
};
