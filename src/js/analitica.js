/**
 * analitica.js - Google Analytics 4 y Vercel Web Analytics.
 * Se carga primero (defer) en todas las páginas; antes vivía en <script> en línea, que la CSP no permite.
 *
 * - GA4: la configuración y los eventos se encolan de inmediato en dataLayer; gtag.js se descarga en la
 *   primera interacción (scroll, toque, tecla, ratón) o a los 4 s de cargar la página, lo que ocurra antes.
 * - Vercel Web Analytics: cola window.va para el script /_vercel/insights/script.js.
 */
(function () {
  'use strict';
  var GA_ID = 'G-621TZX65NL';

  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  window.gtag('js', new Date());
  window.gtag('config', GA_ID);

  var hecho = false;
  var eventos = ['scroll', 'pointerdown', 'keydown', 'touchstart', 'mousemove'];
  function cargar() {
    if (hecho) return;
    hecho = true;
    eventos.forEach(function (e) { window.removeEventListener(e, cargar); });
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
    document.head.appendChild(s);
  }
  eventos.forEach(function (e) { window.addEventListener(e, cargar, { once: true, passive: true }); });
  if (document.readyState === 'complete') setTimeout(cargar, 4000);
  else window.addEventListener('load', function () { setTimeout(cargar, 4000); });

  window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
})();
