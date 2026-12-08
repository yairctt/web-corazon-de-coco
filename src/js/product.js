/**
 * product.js - Catálogo: el HTML ya viene pre-renderizado desde el build.
 * Cada tarjeta es un enlace real a la página del producto; con JS, un clic normal
 * abre además la vista rápida (modal) como mejora progresiva.
 *
 * Historial:
 *  - Al abrir el modal se hace pushState a la URL del producto (/catalogo/...).
 *  - Cerrar el modal (×, fondo, Escape) vuelve atrás en el historial (-> /catalogo).
 *  - El botón "atrás" del navegador/celular cierra el modal en vez de salir del catálogo;
 *    "adelante" lo vuelve a abrir.
 *  - "Ver detalles" sustituye la entrada del modal por /catalogo antes de navegar, para
 *    que "atrás" desde la página del producto regrese al catálogo.
 * Corazón de Coco
 */

(function () {
  'use strict';

  const esModal = (estado) => !!(estado && estado.cdcModal);

  // ------------------------------------------------------------------ Modal (solo la parte visual)
  function mostrarModal(card) {
    const modal = document.getElementById('modalProducto');
    if (!modal || !card) return;
    const nombre = card.dataset.nombre;
    const url = card.getAttribute('href');

    const modalNombre = document.getElementById('modalNombre');
    const modalImagen = document.getElementById('modalImagen');
    const modalDesc = document.getElementById('modalDescripcion');
    const linkWa = document.getElementById('modalWhatsapp');
    const linkDetalles = document.getElementById('modalVerDetalles');

    if (modalNombre) modalNombre.textContent = nombre;
    if (modalImagen) {
      modalImagen.src = card.dataset.imagen;
      modalImagen.alt = nombre;
    }
    if (modalDesc) modalDesc.innerHTML = card.dataset.descripcion;
    // Lupa: el visor usa la foto grande (hasta 1600 px) o, si no hay, la misma del modal
    const btnAmpliar = document.getElementById('modalAmpliar');
    if (btnAmpliar) {
      btnAmpliar.dataset.fotoGrande = card.dataset.fotoGrande || card.dataset.imagen;
      btnAmpliar.dataset.fotoAncho = card.dataset.fotoAncho || '500';
      btnAmpliar.dataset.fotoAlto = card.dataset.fotoAlto || '500';
      btnAmpliar.dataset.fotoAlt = nombre;
      btnAmpliar.setAttribute('aria-label', 'Ampliar foto: ' + nombre);
    }
    const modalFavorito = document.getElementById('modalFavorito');
    if (modalFavorito) modalFavorito.hidden = !card.hasAttribute('data-favorito');
    const modalPrecio = document.getElementById('modalPrecio');
    if (modalPrecio) {
      modalPrecio.textContent = card.dataset.precioDesde || '';
      modalPrecio.hidden = !card.dataset.precioDesde;
    }
    // Presentaciones y sabores (opciones-producto.js): tabla, selectores y WhatsApp con la elección
    const modalOpciones = document.getElementById('modalOpciones');
    const op = window.CDC_OPCIONES;
    const leerLista = (v) => { try { const l = JSON.parse(v || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; } };
    const presentaciones = leerLista(card.dataset.presentaciones);
    const sabores = leerLista(card.dataset.sabores);
    if (modalOpciones) modalOpciones.innerHTML = op ? op.htmlOpciones({ nombre: nombre, presentaciones: presentaciones, sabores: sabores, id: 'modal' }) : '';
    const bloque = modalOpciones && modalOpciones.querySelector('[data-opciones]');
    if (linkWa) {
      if (bloque) linkWa.setAttribute('data-wa-opciones', ''); else linkWa.removeAttribute('data-wa-opciones');
      if (bloque) {
        op.actualizar(bloque);
      } else {
        linkWa.href = "https://wa.me/" + window.WHATSAPP_NUMERO + "?text=" + encodeURIComponent("¡Hola! Me gustaría cotizar: " + nombre + ". ¿Me comparten el precio y la disponibilidad?");
      }
    }
    // Pasteles: "Pedir este diseño" (lleva a /disenar con el diseño precargado) y WhatsApp pasa a secundario.
    // Las demás categorías siguen con "Pedir por WhatsApp" como acción principal.
    const linkPedir = document.getElementById('modalPedirDiseno');
    const pedir = card.dataset.pedir || '';
    if (linkPedir) {
      linkPedir.hidden = !pedir;
      if (pedir) linkPedir.href = pedir;
    }
    if (linkWa) {
      linkWa.classList.toggle('btn-primary-custom', !pedir);
      linkWa.classList.toggle('btn-outline-custom', !!pedir);
      linkWa.classList.toggle('btn-sobre-blanco', !!pedir);
    }
    if (linkDetalles) linkDetalles.href = url;
    const btnCompartir = document.getElementById('modalCompartir');
    if (btnCompartir) { btnCompartir.dataset.url = url; btnCompartir.dataset.titulo = nombre; }

    if (!modal.classList.contains('show')) {
      modal.classList.add('show');
      if (typeof window.lockBodyScroll === 'function') {
        window.lockBodyScroll();
      } else {
        document.documentElement.style.overflow = 'hidden';
        document.body.style.overflow = 'hidden';
      }
    }
  }

  function ocultarModal() {
    const modal = document.getElementById('modalProducto');
    if (!modal || !modal.classList.contains('show')) return;
    modal.classList.remove('show');
    if (typeof window.unlockBodyScroll === 'function') {
      window.unlockBodyScroll();
    } else {
      document.documentElement.style.overflow = '';
      document.body.style.overflow = '';
    }
  }

  const tarjetaPorUrl = (url) => document.querySelector('#catalogo a.boutique-product-card[href="' + CSS.escape(url) + '"]');

  // ------------------------------------------------------------------ API pública (la usan custom.js y onclick)
  window.abrirModal = function (card) {
    mostrarModal(card);
    const url = card.getAttribute('href');
    if (!esModal(history.state)) {
      history.pushState({ cdcModal: url }, '', url);
    } else {
      history.replaceState({ cdcModal: url }, '', url);
    }
  };

  // Cerrar = volver a la entrada anterior (/catalogo); el popstate oculta el modal
  window.cerrarModal = function () {
    if (esModal(history.state)) {
      history.back();
    } else {
      ocultarModal();
    }
  };

  // ------------------------------------------------------------------ Eventos
  document.addEventListener('DOMContentLoaded', function () {
    const modal = document.getElementById('modalProducto');
    const catalogo = document.getElementById('catalogo');
    const spanCerrar = document.querySelector('.boutique-modal-close');
    const linkDetalles = document.getElementById('modalVerDetalles');
    // Si la página se cargó con la URL de un producto (recarga con el modal abierto), el catálogo es /catalogo
    const esUrlProducto = /^\/catalogo\/[^/]+\/[^/]+/.test(location.pathname);
    const urlCatalogo = esUrlProducto ? '/catalogo' : location.pathname + location.search + location.hash;

    // Si la página se abrió con un estado de modal (p. ej. recarga), mostrarlo
    if (esModal(history.state)) {
      const card = tarjetaPorUrl(history.state.cdcModal);
      if (card) mostrarModal(card); else history.replaceState(null, '', urlCatalogo);
    }

    // Clic normal en una tarjeta -> vista rápida.
    // Ctrl/Cmd/Shift/Alt + clic, clic central o "abrir en pestaña nueva" siguen el enlace (sin preventDefault).
    if (catalogo && modal) {
      catalogo.addEventListener('click', function (e) {
        const card = e.target.closest('a.boutique-product-card');
        if (!card || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        window.abrirModal(card);
      });
    }

    // "Ver detalles": navegar a la página del producto dejando /catalogo como entrada anterior
    if (linkDetalles) {
      linkDetalles.addEventListener('click', function (e) {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        const destino = linkDetalles.getAttribute('href');
        if (esModal(history.state)) history.replaceState(null, '', urlCatalogo);
        location.assign(destino);
      });
    }

    // Atrás/adelante del navegador
    window.addEventListener('popstate', function (e) {
      if (esModal(e.state)) {
        const card = tarjetaPorUrl(e.state.cdcModal);
        if (card) mostrarModal(card);
      } else {
        ocultarModal();
      }
    });

    // Al volver con la caché del navegador (bfcache), sincronizar el modal con la URL
    window.addEventListener('pageshow', function (e) {
      if (e.persisted && !esModal(history.state)) ocultarModal();
    });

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
