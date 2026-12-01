/**
 * ==========================================================================
 * CORAZÓN DE COCO - MOTOR DE REBANADAS & BANDEJA DE ANTOJOS (FASE 2)
 * Mobile-First, sin stickers/emojis.
 * ==========================================================================
 */

const WHATSAPP_PHONE = "5212881409816";

// Catálogo base de porciones individuales y antojitos del día (fotos reales circulares)
const ANTOJOS_BASE = [
  {
    id: "cheesecake-oreo",
    nombre: "Cheesecake Helado de Oreo",
    descripcion: "Cremosa base tipo helado con galletas Oreo crujientes.",
    precio: 60,
    imagen: "images/postre.webp",
    badge: "Más vendido",
    esHot: true,
    disponible: true
  },
  {
    id: "cheesecake-fresas",
    nombre: "Cheesecake con Fresas",
    descripcion: "Queso crema suave con fresas frescas maceradas al momento.",
    precio: 65,
    imagen: "images/chesscake_con_fresas.webp",
    badge: "Gourmet",
    esHot: false,
    disponible: true
  },
  {
    id: "red-velvet",
    nombre: "Rebanada Red Velvet",
    descripcion: "Bizcocho de terciopelo rojo con frosting tradicional de queso crema.",
    precio: 60,
    imagen: "images/clasico_red_velvet.webp",
    badge: "Clásico",
    esHot: true,
    disponible: true
  },
  {
    id: "pastel-matilda",
    nombre: "Pastel Matilda Triple Chocolate",
    descripcion: "Tres capas de chocolate fudge húmedo e intenso.",
    precio: 65,
    imagen: "images/pastel_matilda.webp",
    badge: "Especial",
    esHot: true,
    disponible: true
  },
  {
    id: "pay-queso",
    nombre: "Pay de Queso Cremoso",
    descripcion: "Receta horneada sobre base crujiente de galleta de mantequilla.",
    precio: 50,
    imagen: "images/pay_de_queso.webp",
    badge: "Tradicional",
    esHot: false,
    disponible: true
  },
  {
    id: "carlota-limon",
    nombre: "Carlota de Limón Helada",
    descripcion: "Capas de crema cítrica refrescante y galleta María.",
    precio: 45,
    imagen: "images/postres_enteros.webp",
    badge: "Cítrico",
    esHot: false,
    disponible: true
  },
  {
    id: "chocoflan",
    nombre: "Chocoflan Tradicional",
    descripcion: "Pastel de chocolate esponjoso con flan napolitano horneado.",
    precio: 50,
    imagen: "images/chocofl.webp",
    badge: "Dos en uno",
    esHot: false,
    disponible: true
  },
  {
    id: "brownie-chispas",
    nombre: "Brownie con Chispas",
    descripcion: "Horneado con nuez y trozos de chocolate semi-amargo.",
    precio: 35,
    imagen: "images/brownie.webp",
    badge: "Horneado hoy",
    esHot: false,
    disponible: true
  },
  {
    id: "fresas-brillo",
    nombre: "Copa de Fresas con Brillo",
    descripcion: "Fresas seleccionadas cubiertas de chocolate y acabado comestible.",
    precio: 85,
    imagen: "images/fresas_con_brillo.webp",
    badge: "Exclusivo",
    esHot: false,
    disponible: true
  },
  {
    id: "mini-pastel-2m",
    nombre: "Mini Pastel Cumple-mes",
    descripcion: "Porción para 1-2 personas. Vainilla húmeda con avellana.",
    precio: 180,
    imagen: "images/pastel_2_meses.webp",
    badge: "Para compartir",
    esHot: true,
    disponible: true
  }
];

let catalogoAntojos = [];
let bandejaAntojos = {};

// Las fotos se migraron de PNG a WebP: corrige rutas antiguas guardadas en localStorage
function migrarRutaImagen(ruta) {
  return typeof ruta === "string" ? ruta.replace(/^(images\/[^/]+)\.png$/, "$1.webp") : ruta;
}

// El catálogo del día viene del código (ya no hay panel admin); se borra el que guardaba el panel anterior
function cargarCatalogoAntojos() {
  catalogoAntojos = JSON.parse(JSON.stringify(ANTOJOS_BASE));
  try { localStorage.removeItem("corazon_catalogo_antojos_v2"); } catch (e) {}
}

function cargarBandejaStorage() {
  try {
    const guardado = localStorage.getItem("corazon_bandeja_antojos");
    if (guardado) {
      bandejaAntojos = JSON.parse(guardado);
      Object.values(bandejaAntojos).forEach(item => { item.imagen = migrarRutaImagen(item.imagen); });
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
  renderizarGridAntojos();
  crearElementosBandejaEnDOM();
  actualizarUIBandeja();

});

// Renderizar tarjetas de rebanadas en el Store
function renderizarGridAntojos() {
  const contenedor = document.getElementById("gridAntojos");
  if (!contenedor) return;

  contenedor.innerHTML = catalogoAntojos.map((item, idx) => {
    const estaDisponible = item.disponible !== false;
    const badgeClass = item.esHot ? "rebanada-badge hot" : "rebanada-badge";
    const statusOverlay = estaDisponible ? "" : `
      <div style="position: absolute; inset: 0; background: rgba(255,255,255,0.88); border-radius: 20px; z-index: 10; display: flex; flex-direction: column; align-items: center; justify-content: center; backdrop-filter: blur(2px);">
        <span style="background: #2E4057; color: #FFF; font-weight: 700; font-size: 0.8rem; padding: 5px 14px; border-radius: 999px; text-transform: uppercase; letter-spacing: 0.5px;">Agotado por hoy</span>
        <p style="color: #666; font-size: 0.78rem; margin-top: 5px; margin-bottom: 0;">Horneamos más pronto</p>
      </div>
    `;

    return `
      <div class="col-6 col-md-4 col-lg-3 mb-3 d-flex rebanada-col">
        <div class="rebanada-card w-100 ${estaDisponible ? '' : 'rebanada-agotada'}" style="position: relative;">
          ${statusOverlay}
          <span class="${badgeClass}">${item.badge || 'Del día'}</span>
          
          <div class="pastry-circle-frame compact">
            <img src="${item.imagen}" alt="${item.nombre}" width="500" height="500"${idx === 0 ? '' : ' loading="lazy"'}>
          </div>
          
          <div class="rebanada-info">
            <h3 class="rebanada-name">${item.nombre}</h3>
            <p class="rebanada-desc">${item.descripcion}</p>
          </div>

          <div class="rebanada-footer">
            <div class="rebanada-price-row">
              <div class="rebanada-price">$${item.precio} <span>MXN</span></div>
              ${estaDisponible ? `
                <div class="qty-control" id="qty-wrapper-${item.id}">
                  <button type="button" class="qty-btn" onclick="cambiarQtyCard('${item.id}', -1)" aria-label="Disminuir">-</button>
                  <span class="qty-val" id="qty-val-${item.id}">1</span>
                  <button type="button" class="qty-btn" onclick="cambiarQtyCard('${item.id}', 1)" aria-label="Aumentar">+</button>
                </div>
              ` : `<span style="font-size: 0.85rem; color: #888; font-weight: 600;">Agotado</span>`}
            </div>

            ${estaDisponible ? `
              <button type="button" class="btn-add-antojo" onclick="agregarAlCarritoCard('${item.id}')">
                <i class="fa fa-shopping-basket"></i> Agregar a mi pedido
              </button>
            ` : `
              <button type="button" class="btn-add-antojo" disabled style="opacity: 0.5; cursor: not-allowed; background: #999;">
                No disponible hoy
              </button>
            `}
          </div>
        </div>
      </div>
    `;
  }).join("");
}

window.cambiarQtyCard = function(id, delta) {
  const span = document.getElementById(`qty-val-${id}`);
  if (!span) return;
  let val = parseInt(span.textContent) || 1;
  val = Math.max(1, Math.min(10, val + delta));
  span.textContent = val;
};

window.agregarAlCarritoCard = function(id) {
  const item = catalogoAntojos.find(p => p.id === id);
  if (!item || item.disponible === false) return;

  const span = document.getElementById(`qty-val-${id}`);
  const qtyToAdd = span ? parseInt(span.textContent) || 1 : 1;

  if (bandejaAntojos[id]) {
    bandejaAntojos[id].qty += qtyToAdd;
  } else {
    bandejaAntojos[id] = {
      id: item.id,
      nombre: item.nombre,
      precio: item.precio,
      imagen: item.imagen,
      qty: qtyToAdd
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
      <button type="button" class="bandeja-btn-abrir" onclick="abrirModalCajita()">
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
          <button type="button" class="cajita-close-btn" onclick="cerrarModalCajita()">&times;</button>
        </div>

        <div id="cajitaBody" class="cajita-body"></div>

        <div class="cajita-footer">
          <div class="cajita-total-row">
            <span class="cajita-total-label">Total a pagar:</span>
            <span id="cajitaModalTotal" class="cajita-total-val">$0 MXN</span>
          </div>
          <a id="btnPedirWhatsappCajita" href="#" target="_blank" rel="noopener" class="btn-pedir-cajita-wa" data-wa-origen="bandeja">
            <i class="fa fa-whatsapp" style="font-size: 1.25rem;"></i> Pedir por WhatsApp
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
        <a href="/#antojos" onclick="cerrarModalCajita()" class="btn-primary-custom" style="font-size: 0.88rem; padding: 9px 22px; text-decoration: none;">
          <i class="fa fa-cutlery mr-1"></i> Ver Rebanadas de Hoy
        </a>
      </div>
    `;
    btnWa.style.display = "none";
    return;
  }

  btnWa.style.display = "flex";

  body.innerHTML = items.map(item => `
    <div class="cajita-item-row">
      <img src="${item.imagen}" alt="${item.nombre}" class="cajita-item-img" width="500" height="500" loading="lazy">
      <div class="cajita-item-det">
        <div class="cajita-item-nombre">${item.nombre}</div>
        <div class="cajita-item-precio">$${item.precio} c/u &bull; Subtotal: $${item.precio * item.qty}</div>
      </div>
      <div class="qty-control">
        <button type="button" class="qty-btn" onclick="modificarItemBandeja('${item.id}', -1)">-</button>
        <span class="qty-val">${item.qty}</span>
        <button type="button" class="qty-btn" onclick="modificarItemBandeja('${item.id}', 1)">+</button>
      </div>
      <button type="button" class="cajita-item-del" onclick="eliminarItemBandeja('${item.id}')" title="Quitar">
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
  bandejaAntojos[id].qty += delta;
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
