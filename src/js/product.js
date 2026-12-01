/**
 * product.js - Catálogo: el HTML ya viene pre-renderizado desde el build.
 * Cada tarjeta es un enlace real a la página del producto; con JS se abre
 * además la vista rápida (modal) como mejora progresiva.
 * Corazón de Coco
 */

(function () {
  'use strict';

  // 1. Modal Quick-View Boutique
  window.abrirModal = function (nombre, imagen, descripcion) {
    const modal = document.getElementById('modalProducto');
    if (!modal) return;

    const modalNombre = document.getElementById('modalNombre');
    const modalImagen = document.getElementById('modalImagen');
    const modalDesc = document.getElementById('modalDescripcion');
    const modalActionLink = document.querySelector('.boutique-modal-actions a');

    if (modalNombre) modalNombre.textContent = nombre;
    if (modalImagen) {
      modalImagen.src = imagen;
      modalImagen.alt = nombre;
    }
    if (modalDesc) modalDesc.innerHTML = descripcion;

    if (modalActionLink) {
      const waLink = "https://wa.me/5212881409816?text=" + encodeURIComponent("¡Hola! Me gustaría cotizar el producto: " + nombre + " (vía web - catálogo)");
      modalActionLink.href = waLink;
    }

    modal.classList.add('show');
    if (typeof window.lockBodyScroll === 'function') {
      window.lockBodyScroll();
    } else {
      document.documentElement.style.overflow = 'hidden';
      document.body.style.overflow = 'hidden';
    }
  };

  window.cerrarModal = function () {
    const modal = document.getElementById('modalProducto');
    if (!modal) return;

    modal.classList.remove('show');
    if (typeof window.unlockBodyScroll === 'function') {
      window.unlockBodyScroll();
    } else {
      document.documentElement.style.overflow = '';
      document.body.style.overflow = '';
    }
  };

  // 2. Listeners
  document.addEventListener('DOMContentLoaded', function () {
    const modal = document.getElementById('modalProducto');
    const spanCerrar = document.querySelector('.boutique-modal-close');

    // Clic normal en una tarjeta -> vista rápida. Ctrl/Cmd/Shift/botón central abren la página del producto.
    const catalogo = document.getElementById('catalogo');
    if (catalogo && modal) {
      catalogo.addEventListener('click', function (e) {
        const card = e.target.closest('a.boutique-product-card');
        if (!card || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        window.abrirModal(card.dataset.nombre, card.dataset.imagen, card.dataset.descripcion);
      });
    }

    if (spanCerrar) {
      spanCerrar.onclick = window.cerrarModal;
    }

    if (modal) {
      modal.addEventListener('click', function (event) {
        if (event.target === modal) {
          window.cerrarModal();
        }
      });

      modal.addEventListener('touchmove', function (event) {
        if (event.target === modal) {
          event.preventDefault();
        }
      }, { passive: false });
    }
  });

})();
