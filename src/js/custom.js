/**
 * custom.js - Lógica interactiva global y gestión de navegación
 * Corazón de Coco
 */

// ==========================================================================
// 1. GESTOR GLOBAL DE BLOQUEO DE SCROLL (BODY SCROLL LOCK ROBUSTO)
// ==========================================================================
(function() {
    let scrollLockCount = 0;
    let originalBodyPaddingRight = "";

    window.lockBodyScroll = function() {
        scrollLockCount++;
        if (scrollLockCount === 1) {
            const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
            originalBodyPaddingRight = document.body.style.paddingRight || "";

            if (scrollbarWidth > 0) {
                document.body.style.paddingRight = `${scrollbarWidth}px`;
            }

            document.documentElement.classList.add("modal-open-scroll-lock");
            document.body.classList.add("modal-open-scroll-lock");
            document.documentElement.style.overflow = "hidden";
            document.body.style.overflow = "hidden";
        }
    };

    window.unlockBodyScroll = function(force) {
        if (force) {
            scrollLockCount = 0;
        } else {
            scrollLockCount = Math.max(0, scrollLockCount - 1);
        }

        // Si ya no quedan menús ni modales abiertos en pantalla, liberar completamente el scroll
        const hayOverlaysAbiertos = document.querySelector(
            ".cajita-modal-overlay.open, .app-drawer-overlay.open, .boutique-modal.show"
        );

        if (!hayOverlaysAbiertos || scrollLockCount === 0) {
            scrollLockCount = 0;
            document.documentElement.classList.remove("modal-open-scroll-lock");
            document.body.classList.remove("modal-open-scroll-lock");
            document.documentElement.style.overflow = "";
            document.body.style.overflow = "";
            document.body.style.paddingRight = originalBodyPaddingRight;
        }
    };
})();

// ==========================================================================
// 2. GESTIÓN DEL MENÚ LATERAL (APP SLIDE DRAWER)
// ==========================================================================
window.abrirAppDrawer = function() {
    const drawer = document.getElementById("appDrawerOverlay");
    if (drawer) {
        drawer.classList.add("open");
        if (typeof window.lockBodyScroll === "function") {
            window.lockBodyScroll();
        }
    }
};

window.cerrarAppDrawer = function() {
    const drawer = document.getElementById("appDrawerOverlay");
    if (drawer) {
        drawer.classList.remove("open");
        if (typeof window.unlockBodyScroll === "function") {
            window.unlockBodyScroll();
        }
    }
};

// ==========================================================================
// 3. INICIALIZACIÓN GLOBAL DE EVENTOS AL CARGAR EL DOM
// ==========================================================================
document.addEventListener("DOMContentLoaded", function() {
    // A. Actualizar año de copyright automáticamente
    const currentYear = new Date().getFullYear();
    document.querySelectorAll("#displayYear").forEach(function(el) {
        el.textContent = currentYear;
    });

    // B. Control de eventos del Slide Drawer Lateral
    const drawer = document.getElementById("appDrawerOverlay");
    if (drawer) {
        drawer.addEventListener("click", function(e) {
            if (e.target === drawer) {
                cerrarAppDrawer();
            }
        });

        // Prevenir scroll en móviles al tocar el fondo oscuro
        drawer.addEventListener("touchmove", function(e) {
            if (e.target === drawer) {
                e.preventDefault();
            }
        }, { passive: false });
    }

    // C. Escuchar tecla Escape para cerrar cualquier overlay activo
    document.addEventListener("keydown", function(e) {
        if (e.key === "Escape") {
            if (drawer && drawer.classList.contains("open")) {
                cerrarAppDrawer();
            }
            if (typeof window.cerrarModalCajita === "function") {
                window.cerrarModalCajita();
            }
            if (typeof window.cerrarModal === "function") {
                window.cerrarModal();
            }
        }
    });

    // D. Estado guardado de la barra superior (Top Bar)
    try {
        if (sessionStorage.getItem('cdc_topbar_dismissed') === 'true') {
            const topBar = document.querySelector('.top-bar');
            if (topBar) {
                topBar.classList.add('top-bar-hidden');
            }
        }
    } catch (e) {}
});

// ==========================================================================
// 4. FUNCIONES UTILITARIAS GLOBALES
// ==========================================================================
function cerrarTopBar() {
    const topBar = document.querySelector('.top-bar');
    if (topBar) {
        topBar.classList.add('top-bar-hidden');
        try {
            sessionStorage.setItem('cdc_topbar_dismissed', 'true');
        } catch (e) {}
    }
}

// ==========================================================================
// 5. MEDICIÓN DE CLICS A WHATSAPP (GA4)
// ==========================================================================
// Número del negocio para todos los enlaces wa.me: lo pone el build desde Ajustes (meta cdc-whatsapp)
// y en-vivo.js lo actualiza si la dueña lo cambia en el panel.
window.WHATSAPP_NUMERO = (document.querySelector('meta[name="cdc-whatsapp"]') || {}).content || "";

// Envía el evento click_whatsapp a GA4 con el origen del clic
window.trackWa = function(origen) {
    try {
        if (typeof window.gtag === 'function') {
            window.gtag('event', 'click_whatsapp', { origen: origen || 'desconocido' });
        }
    } catch (e) {}
};

// Delegación: cualquier enlace a wa.me (también los generados por JS) dispara trackWa
// usando su atributo data-wa-origen.
document.addEventListener('click', function(e) {
    const enlace = e.target.closest ? e.target.closest('a[href*="wa.me/"]') : null;
    if (enlace) {
        window.trackWa(enlace.getAttribute('data-wa-origen'));
    }
});
// ==========================================================================
// 6. ACCIONES DECLARATIVAS (data-accion)
// ==========================================================================
// Reemplazan los onclick="…" en línea (la política de seguridad CSP no permite JavaScript en atributos).
// Un solo listener atiende también los botones que se crean después con JS (bandeja, tarjetas).
document.addEventListener('click', function(e) {
    const el = e.target.closest ? e.target.closest('[data-accion]') : null;
    if (!el) return;
    const d = el.dataset;
    const llamar = function(nombre) {
        const args = Array.prototype.slice.call(arguments, 1);
        if (typeof window[nombre] === 'function') window[nombre].apply(null, args);
    };
    switch (d.accion) {
        case 'abrir-drawer': llamar('abrirAppDrawer'); break;
        case 'cerrar-drawer': llamar('cerrarAppDrawer'); break;
        case 'cerrar-topbar': cerrarTopBar(); break;
        case 'abrir-bandeja': llamar('abrirModalCajita'); break;
        case 'cerrar-bandeja': llamar('cerrarModalCajita'); break;
        case 'cantidad-tarjeta': llamar('cambiarQtyCard', d.id, Number(d.delta)); break;
        case 'agregar-tarjeta': llamar('agregarAlCarritoCard', d.id); break;
        case 'cantidad-bandeja': llamar('modificarItemBandeja', d.id, Number(d.delta)); break;
        case 'quitar-bandeja': llamar('eliminarItemBandeja', d.id); break;
        case 'precargar-diseno': llamar('precargarDisenoEnBuilder', d, el); break;
        case 'compartir': compartir(el); break;
        case 'ampliar-foto': llamar('abrirVisorFoto', el); break;
        case 'hacer-pedido-rebanadas': llamar('cdcPedirRebanadas'); break;
    }
});

// ==========================================================================
// 7. COMPARTIR (modal del catálogo y página de producto)
// ==========================================================================
// Hoja de compartir del teléfono (Web Share API) y, si no existe, copiar el enlace.
// Siempre comparte la dirección pública del sitio (la de la etiqueta canonical), aunque se esté en una prueba.
async function compartir(el) {
    const canonical = document.querySelector('link[rel="canonical"]');
    const base = canonical ? new URL(canonical.href).origin : location.origin;
    const url = new URL(el.dataset.url || location.pathname, base).href;
    const titulo = el.dataset.titulo || document.title;
    const texto = 'Mira este diseño de Corazón de Coco: ' + titulo;
    const registrar = function(metodo) {
        if (typeof window.gtag === 'function') window.gtag('event', 'compartir', { metodo: metodo, url: url });
    };
    if (navigator.share) {
        try {
            await navigator.share({ title: titulo, text: texto, url: url });
            registrar('nativo');
        } catch (e) { /* la persona canceló */ }
        return;
    }
    let copiado = false;
    try {
        await navigator.clipboard.writeText(url);
        copiado = true;
    } catch (e) {
        // Respaldo para navegadores sin portapapeles moderno
        const campo = document.createElement('textarea');
        campo.value = url;
        campo.setAttribute('readonly', '');
        campo.style.position = 'fixed';
        campo.style.opacity = '0';
        document.body.appendChild(campo);
        campo.select();
        try { copiado = document.execCommand('copy'); } catch (err) { copiado = false; }
        campo.remove();
    }
    const aviso = copiado ? 'Enlace copiado. Pégalo donde quieras compartirlo.' : 'No se pudo copiar. Enlace: ' + url;
    if (typeof window.mostrarToast === 'function') window.mostrarToast(aviso);
    registrar(copiado ? 'copiar' : 'fallo');
}

// ==========================================================================
// 8. FORMULARIO DE PEDIDO (se descarga solo al tocar "Hacer pedido")
// ==========================================================================
let cargaPedido = null;
window.cdcCargarPedido = function() {
    if (window.cdcPedido) return Promise.resolve(window.cdcPedido);
    if (!cargaPedido) {
        cargaPedido = new Promise(function(ok, mal) {
            const meta = document.querySelector('meta[name="cdc-js-pedido"]');
            if (!meta || !meta.content) return mal(new Error('sin formulario'));
            const s = document.createElement('script');
            s.src = meta.content;
            s.addEventListener('load', function() { window.cdcPedido ? ok(window.cdcPedido) : mal(new Error('formulario')); });
            s.addEventListener('error', function() { cargaPedido = null; mal(new Error('formulario')); });
            document.head.appendChild(s);
        });
    }
    return cargaPedido;
};
