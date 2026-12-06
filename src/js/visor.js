/**
 * visor.js - Visor de fotos a pantalla completa con zoom (página del producto y vista rápida del catálogo).
 *
 * Se abre con la lupa (data-accion="ampliar-foto", la atiende custom.js) o tocando la foto ([data-ampliar]).
 * La lupa trae la foto grande en data-foto-grande (hasta 1600 px, nunca ampliada artificialmente) y sus medidas.
 * Mientras carga se muestra la foto que ya está en la página.
 *
 * Zoom: pellizco, doble toque, clic, rueda del ratón y teclas + / − / 0 (flechas para moverse).
 * Cerrar: botón ×, Esc, tocar fuera de la foto o deslizar hacia abajo. Atrás del navegador también lo cierra.
 * Accesible: role="dialog" + aria-modal, el foco queda dentro y vuelve al botón que lo abrió.
 * Corazón de Coco
 */
(function () {
  'use strict';

  const ZOOM_MAX = 4;
  const ZOOM_CLIC = 2.5;
  let visor, img, cerrarBtn, origen = null;
  let s = 1, tx = 0, ty = 0;       // escala y desplazamiento de la foto
  let natW = 1, natH = 1;          // proporción de la foto
  const punteros = new Map();
  let gesto = null;                // { tipo: 'mover' | 'pellizco' | 'bajar', ... }
  let ultimoToque = 0, arrastro = false, tipoPuntero = 'mouse';

  function crear() {
    visor = document.createElement('div');
    visor.className = 'visor-foto';
    visor.setAttribute('role', 'dialog');
    visor.setAttribute('aria-modal', 'true');
    visor.hidden = true;
    visor.innerHTML =
      '<button type="button" class="visor-cerrar" aria-label="Cerrar foto">&times;</button>' +
      '<img class="visor-img" alt="" draggable="false">';
    document.body.appendChild(visor);
    img = visor.querySelector('.visor-img');
    cerrarBtn = visor.querySelector('.visor-cerrar');
    cerrarBtn.addEventListener('click', cerrar);

    visor.addEventListener('pointerdown', alBajar);
    visor.addEventListener('pointermove', alMover);
    visor.addEventListener('pointerup', alSubir);
    visor.addEventListener('pointercancel', alSubir);
    visor.addEventListener('wheel', alRueda, { passive: false });
    visor.addEventListener('click', alClic);
    visor.addEventListener('dblclick', (e) => e.preventDefault());
    // Teclado: en captura, para que el Esc no cierre también la vista rápida que está debajo
    window.addEventListener('keydown', alTecla, true);
    window.addEventListener('popstate', cerrar);
    window.addEventListener('resize', () => { if (abierto()) aplicar(); });
  }

  const abierto = () => visor && !visor.hidden;

  // Tamaño de la foto ajustada a la pantalla (escala 1)
  function base() {
    const vw = visor.clientWidth, vh = visor.clientHeight;
    const f = Math.min(vw / natW, vh / natH);
    return { w: natW * f, h: natH * f, vw, vh };
  }

  // Evita que la foto se salga: con zoom, sus bordes no pueden despegarse de los de la pantalla
  function limitar() {
    const b = base();
    const mx = Math.max(0, (b.w * s - b.vw) / 2), my = Math.max(0, (b.h * s - b.vh) / 2);
    tx = Math.min(mx, Math.max(-mx, tx));
    ty = Math.min(my, Math.max(-my, ty));
  }

  function aplicar(animar) {
    const b = base();
    img.style.width = b.w + 'px';
    img.style.height = b.h + 'px';
    img.style.left = (b.vw - b.w) / 2 + 'px';
    img.style.top = (b.vh - b.h) / 2 + 'px';
    img.classList.toggle('visor-animar', !!animar);
    img.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + s + ')';
    visor.classList.toggle('visor-zoom', s > 1.01);
  }

  // Escala alrededor de un punto de la pantalla (px, py), que queda fijo
  function zoomEn(nueva, px, py, animar) {
    nueva = Math.min(ZOOM_MAX, Math.max(1, nueva));
    const r = visor.getBoundingClientRect();
    const cx = px - r.left - r.width / 2, cy = py - r.top - r.height / 2;
    tx = cx - (nueva / s) * (cx - tx);
    ty = cy - (nueva / s) * (cy - ty);
    s = nueva;
    if (s === 1) { tx = 0; ty = 0; }
    limitar();
    aplicar(animar);
  }

  function centro() {
    const r = visor.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  }

  // ------------------------------------------------------------------ Abrir / cerrar
  window.abrirVisorFoto = function (boton) {
    if (!boton) return;
    if (!visor) crear();
    if (abierto()) return;
    origen = boton;
    const contenedor = boton.closest('.foto-con-sello');
    const actual = contenedor && contenedor.querySelector('img');
    const grande = boton.dataset.fotoGrande;
    natW = Number(boton.dataset.fotoAncho) || (actual && actual.naturalWidth) || 1;
    natH = Number(boton.dataset.fotoAlto) || (actual && actual.naturalHeight) || 1;
    const alt = boton.dataset.fotoAlt || (actual && actual.alt) || '';
    visor.setAttribute('aria-label', alt ? 'Foto ampliada: ' + alt : 'Foto ampliada');
    img.alt = alt;
    // Primero la foto que ya se ve (instantánea); luego la grande, cuando termine de cargar
    img.removeAttribute('srcset');
    img.src = (actual && (actual.currentSrc || actual.src)) || grande || '';
    if (grande && grande !== img.src) {
      const pre = new Image();
      pre.decoding = 'async';
      pre.onload = () => { if (abierto() && origen === boton) img.src = grande; };
      pre.src = grande;
    }
    s = 1; tx = 0; ty = 0;
    visor.style.removeProperty('--visor-fondo');
    visor.hidden = false;
    aplicar(); // se mide ya visible
    // Dos cuadros: primero se muestra, luego se anima la entrada
    requestAnimationFrame(() => requestAnimationFrame(() => visor.classList.add('visor-abierto')));
    if (typeof window.lockBodyScroll === 'function') window.lockBodyScroll();
    cerrarBtn.focus({ preventScroll: true });
  };

  function cerrar() {
    if (!abierto()) return;
    visor.classList.remove('visor-abierto', 'visor-zoom');
    visor.hidden = true;
    img.removeAttribute('src');
    punteros.clear(); gesto = null;
    if (typeof window.unlockBodyScroll === 'function') window.unlockBodyScroll();
    if (origen && document.contains(origen)) origen.focus({ preventScroll: true });
    origen = null;
  }

  // ------------------------------------------------------------------ Teclado (foco atrapado, Esc, zoom)
  function alTecla(e) {
    if (!abierto()) return;
    const [cx, cy] = centro();
    switch (e.key) {
      case 'Escape':
        e.preventDefault(); e.stopPropagation(); cerrar(); return;
      case 'Tab':
        // Único control enfocable: el foco se queda en el botón de cerrar
        e.preventDefault(); cerrarBtn.focus(); return;
      case '+': case '=':
        e.preventDefault(); zoomEn(s * 1.5, cx, cy, true); return;
      case '-': case '_':
        e.preventDefault(); zoomEn(s / 1.5, cx, cy, true); return;
      case '0':
        e.preventDefault(); zoomEn(1, cx, cy, true); return;
      case 'ArrowLeft': case 'ArrowRight': case 'ArrowUp': case 'ArrowDown':
        if (s <= 1) return;
        e.preventDefault();
        tx += e.key === 'ArrowLeft' ? 60 : e.key === 'ArrowRight' ? -60 : 0;
        ty += e.key === 'ArrowUp' ? 60 : e.key === 'ArrowDown' ? -60 : 0;
        limitar(); aplicar(true);
    }
  }

  // ------------------------------------------------------------------ Ratón y toque
  function alRueda(e) {
    e.preventDefault();
    zoomEn(s * Math.exp(-e.deltaY * 0.0025), e.clientX, e.clientY);
  }

  const distancia = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  function alBajar(e) {
    if (e.target === cerrarBtn) return;
    tipoPuntero = e.pointerType;
    punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { visor.setPointerCapture(e.pointerId); } catch (_) { /* sin captura */ }
    arrastro = false;
    if (punteros.size === 2) {
      if (gesto && gesto.tipo === 'bajar') { tx = 0; ty = 0; visor.style.removeProperty('--visor-fondo'); aplicar(); }
      const [a, b] = [...punteros.values()];
      gesto = { tipo: 'pellizco', d0: distancia(a, b), s0: s, tx0: tx, ty0: ty, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    } else if (punteros.size === 1) {
      gesto = { tipo: s > 1 ? 'mover' : 'bajar', x0: e.clientX, y0: e.clientY, tx0: tx, ty0: ty };
    }
  }

  function alMover(e) {
    if (!punteros.has(e.pointerId) || !gesto) return;
    punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesto.tipo === 'pellizco' && punteros.size >= 2) {
      const [a, b] = [...punteros.values()];
      const nueva = Math.min(ZOOM_MAX, Math.max(1, gesto.s0 * distancia(a, b) / gesto.d0));
      // El punto medio inicial del pellizco queda bajo los dedos
      const r = visor.getBoundingClientRect();
      const cx = gesto.mx - r.left - r.width / 2, cy = gesto.my - r.top - r.height / 2;
      const mx = (a.x + b.x) / 2 - gesto.mx, my = (a.y + b.y) / 2 - gesto.my;
      s = nueva;
      tx = cx - (nueva / gesto.s0) * (cx - gesto.tx0) + mx;
      ty = cy - (nueva / gesto.s0) * (cy - gesto.ty0) + my;
      limitar(); aplicar();
      arrastro = true;
      return;
    }
    const dx = e.clientX - gesto.x0, dy = e.clientY - gesto.y0;
    if (Math.abs(dx) + Math.abs(dy) > 6) arrastro = true;
    if (gesto.tipo === 'mover') {
      tx = gesto.tx0 + dx; ty = gesto.ty0 + dy;
      limitar(); aplicar();
    } else if (gesto.tipo === 'bajar' && e.pointerType !== 'mouse') {
      // Deslizar hacia abajo para cerrar: la foto sigue al dedo y el fondo se aclara
      const bajada = Math.max(0, dy);
      tx = 0; ty = bajada;
      aplicar();
      visor.style.setProperty('--visor-fondo', String(Math.max(0.25, 0.94 - bajada / 400)));
    }
  }

  function alSubir(e) {
    if (!punteros.has(e.pointerId)) return;
    punteros.delete(e.pointerId);
    if (!gesto) return;
    if (gesto.tipo === 'bajar') {
      if (ty > 110) { cerrar(); return; }
      ty = 0; tx = 0;
      visor.style.removeProperty('--visor-fondo');
      aplicar(true);
    }
    if (gesto.tipo === 'pellizco' && punteros.size === 1) {
      // Queda un dedo: sigue moviendo la foto desde donde está
      const [p] = [...punteros.values()];
      gesto = { tipo: s > 1 ? 'mover' : 'bajar', x0: p.x, y0: p.y, tx0: tx, ty0: ty };
      return;
    }
    if (!punteros.size) {
      if (s < 1.02 && gesto.tipo === 'pellizco') zoomEn(1, 0, 0, true);
      gesto = null;
    }
  }

  // Clic / toque sin arrastrar: fuera de la foto cierra; sobre ella acerca o aleja (en touch, doble toque)
  function alClic(e) {
    if (e.target === cerrarBtn || arrastro) return;
    if (e.target !== img) { if (s <= 1) cerrar(); else zoomEn(1, e.clientX, e.clientY, true); return; }
    if (tipoPuntero !== 'mouse') {
      const ahora = Date.now();
      if (ahora - ultimoToque > 320) { ultimoToque = ahora; return; }
      ultimoToque = 0;
    }
    zoomEn(s > 1 ? 1 : ZOOM_CLIC, e.clientX, e.clientY, true);
  }

  // ------------------------------------------------------------------ Tocar la foto de la página también lo abre
  document.addEventListener('click', function (e) {
    const marco = e.target.closest ? e.target.closest('[data-ampliar]') : null;
    if (!marco) return;
    const boton = marco.parentElement && marco.parentElement.querySelector('[data-accion="ampliar-foto"]');
    if (boton) window.abrirVisorFoto(boton);
  });
})();
