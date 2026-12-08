// Generación de contenido pre-renderizado: rebanadas del día, catálogo y páginas de producto.
// `img(ruta, opciones)` es la función que devuelve el HTML de una imagen (la provee build.mjs).
import { htmlTarjetaRebanada, rebanadaPublica, textoPrecioDesde, fraseAnticipacion, textoDias } from "../../src/js/comun/sitio.mjs";
import { enlaceWa } from "../../src/js/comun/whatsapp.cjs";
import { htmlOpciones, mensajeWhatsapp, eleccion, normalizarPresentaciones, normalizarSabores, precioDesdeDe } from "../../src/js/comun/presentaciones.mjs";

export const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const textoPlano = (html) => String(html).replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
export const rutaAbs = (r) => (r.startsWith("/") ? r : "/" + r);

// Categorías cuyos diseños se pueden pedir desde el sitio ("Pedir este diseño" -> /disenar?diseno=<cat>/<slug>).
// Las demás siguen con "Pedir por WhatsApp".
export const CATEGORIAS_PEDIR_DISENO = new Set(["pasteles"]);
export const urlPedirDiseno = (item) => `/disenar?diseno=${item.catSlug}/${item.slug}`;

export function slugify(s) {
  return String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/&/g, " y ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/** Añade categoría, slugs únicos y URL a cada producto de productos.json. */
export function prepararCatalogo(productos) {
  const lista = [];
  for (const [categoria, items] of Object.entries(productos)) {
    const catSlug = slugify(categoria);
    const usados = new Map();
    for (const item of items) {
      const base = slugify(item.nombre);
      const n = (usados.get(base) || 0) + 1;
      usados.set(base, n);
      const slug = n === 1 ? base : `${base}-${n}`;
      lista.push({ ...item, categoria, catSlug, slug, url: `/catalogo/${catSlug}/${slug}` });
    }
  }
  return lista;
}

// ------------------------------------------------------------------ Rebanadas del día (index)
export function renderAntojos(antojos, img) {
  // La plantilla vive en src/js/comun/sitio.mjs y la comparte el sitio en vivo
  return antojos.map((item, idx) => htmlTarjetaRebanada(item,
    img(item.imagen, { alt: item.nombre, lazy: idx !== 0, prioridad: idx === 0, sizes: "(max-width: 380px) 82px, (max-width: 767.98px) 96px, 180px" }))).join("");
}

// ------------------------------------------------------------------ Tarjeta y catálogo
/** Sello "Favorito" (producto destacado): tarjetas, vista rápida y página del producto. */
export const SELLO_FAVORITO = `<span class="sello-favorito" role="img" aria-label="Favorito" title="Favorito"><i class="fa fa-heart"></i></span>`;

/** Foto grande para el visor con zoom (data-foto-grande, data-foto-ancho, data-foto-alto). */
const attrsFotoGrande = (item) => (item.fotoGrande
  ? ` data-foto-grande="${esc(item.fotoGrande.url)}" data-foto-ancho="${item.fotoGrande.w}" data-foto-alto="${item.fotoGrande.h}"`
  : "");

/** Botón discreto (lupa) que abre el visor de la foto; src/js/visor.js lo atiende. */
export function botonAmpliar(item, id = "") {
  return `<button type="button"${id ? ` id="${id}"` : ""} class="foto-ampliar" data-accion="ampliar-foto" aria-label="Ampliar foto${item ? `: ${esc(item.nombre)}` : ""}"${item ? attrsFotoGrande(item) + ` data-foto-alt="${esc(item.nombre)}"` : ""}><i class="fa fa-search-plus"></i></button>`;
}

/** Presentaciones y sabores para la vista rápida (JSON en atributos; solo si hay). */
const attrsOpciones = (item) => (item.presentaciones?.length ? ` data-presentaciones="${esc(JSON.stringify(item.presentaciones))}"` : "")
  + (item.sabores?.length ? ` data-sabores="${esc(JSON.stringify(item.sabores))}"` : "");

export function tarjetaProducto(item, img, { lazy = true, prioridad = false } = {}) {
  // Etiqueta (p. ej. "Más vendido"): centrada arriba de la foto, una línea (title con el texto completo por si se corta)
  const badge = item.etiqueta ? `<span class="boutique-badge" title="${esc(item.etiqueta)}">${esc(item.etiqueta)}</span>` : "";
  // Producto destacado en el panel: sello con corazón sobre el borde de la foto, arriba a la derecha
  const favorito = item.destacado ? SELLO_FAVORITO : "";
  const precio = textoPrecioDesde(item.precioDesde);
  return `
          <div class="col-6 col-md-4 col-lg-3 mb-4 px-2">
            <a class="boutique-product-card" href="${item.url}"${CATEGORIAS_PEDIR_DISENO.has(item.catSlug) ? ` data-pedir="${esc(urlPedirDiseno(item))}"` : ""} data-nombre="${esc(item.nombre)}" data-imagen="${esc(item.imagenEstable || rutaAbs(item.imagen))}" data-descripcion="${esc(item.descripcion || "")}"${precio ? ` data-precio-desde="${esc(precio)}"` : ""}${attrsOpciones(item)}${item.destacado ? " data-favorito" : ""}${attrsFotoGrande(item)}>
              <div class="boutique-badge-container">
                ${favorito}${badge}
                <div class="boutique-product-img-wrapper">
                  ${img(item.imagen, { alt: "", lazy, prioridad, sizes: "(max-width: 767.98px) 175px, 220px" })}
                </div>
              </div>
              <div class="boutique-product-info text-center mt-3">
                <h3 class="product-name" style="font-size: 1.1rem; color: var(--color-dark); font-weight: 600; margin-bottom: 5px;">${esc(item.nombre)}</h3>${precio ? `
                <p class="producto-precio">${esc(precio)}</p>` : ""}
              </div>
            </a>
          </div>`;
}

export function renderCatalogo(catalogo, img) {
  const porCategoria = new Map();
  for (const p of catalogo) { if (!porCategoria.has(p.categoria)) porCategoria.set(p.categoria, []); porCategoria.get(p.categoria).push(p); }
  let i = 0;
  let html = "";
  for (const [categoria, items] of porCategoria) {
    html += `
        <div class="boutique-category-section mb-5 pb-3" id="${slugify(categoria)}">
          <div class="heading_container heading_center mb-5">
            <h2 class="boutique-category-title"><a href="/catalogo/${slugify(categoria)}">${esc(categoria)}</a></h2>
          </div>
          <div class="row">${items.map((p) => tarjetaProducto(p, img, { lazy: i !== 0, prioridad: i++ === 0 })).join("")}
          </div>
        </div>`;
  }
  return html;
}

/**
 * Sección "Los favoritos" de Inicio (debajo de Rebanadas): hasta 6 productos destacados con las tarjetas del
 * catálogo. Sin destacados, la sección no se publica.
 */
export const MAX_FAVORITOS = 6;
export function renderFavoritos(catalogo, img, { excluir = new Set() } = {}) {
  // Los productos de una temporada con bloque en Inicio no se repiten aquí
  const favoritos = catalogo.filter((p) => p.destacado && !excluir.has(p.catSlug)).slice(0, MAX_FAVORITOS);
  if (!favoritos.length) return "";
  return `
  <section id="favoritos" class="product_section seccion-favoritos">
    <div class="container">
      <div class="boutique-category-section">
        <div class="heading_container heading_center mb-5">
          <h2 class="boutique-category-title">Los favoritos</h2>
        </div>
        <div class="row justify-content-center">${favoritos.map((p) => tarjetaProducto(p, img)).join("")}
        </div>
        <div class="text-center mt-2">
          <a href="/catalogo" class="btn-outline-custom btn-sobre-blanco">Ver todo el catálogo</a>
        </div>
      </div>
    </div>
  </section>`;
}

/**
 * Bloques de temporada en Inicio: cada categoría de temporada vigente con «Mostrar en Inicio» (ya filtradas por
 * fecha: RLS solo deja ver las vigentes). Nombre, texto, hasta 6 productos (destacados primero, el orden de
 * catalogoDesdeSupabase) y «Ver catálogo». Sin temporadas vigentes no se publica nada.
 */
export function temporadasInicio(categorias, catalogo) {
  return categorias
    .filter((c) => c.temporada && c.mostrar_en_inicio)
    .map((c) => ({ cat: c, items: catalogo.filter((p) => p.catSlug === c.slug) }))
    .filter((t) => t.items.length);
}
export function renderTemporadas(temporadas, img) {
  return temporadas.map(({ cat, items }) => `
  <section id="temporada-${esc(cat.slug)}" class="product_section seccion-temporada">
    <div class="container">
      <div class="boutique-category-section">
        <div class="heading_container heading_center mb-5">
          <h2 class="boutique-category-title">${esc(cat.nombre)}</h2>${cat.texto_inicio ? `
          <p class="temporada-texto">${esc(cat.texto_inicio)}</p>` : ""}
        </div>
        <div class="row justify-content-center">${items.slice(0, MAX_FAVORITOS).map((p) => tarjetaProducto(p, img)).join("")}
        </div>
        <div class="text-center mt-2">
          <a href="/catalogo/${esc(cat.slug)}" class="btn-primary-custom">Ver catálogo</a>
        </div>
      </div>
    </div>
  </section>`).join("");
}

// ------------------------------------------------------------------ Página de producto
/** Nota bajo la descripción: válida para cualquier producto (va seguida de la frase de anticipación de Ajustes). */
export const NOTA_PRODUCTO = "Pídelo tal cual o con tus cambios y te confirmamos precio y disponibilidad por WhatsApp.";
// Una sola plantilla para todos los productos de todas las categorías: "Cómo pedir", "Datos útiles" y
// "Preguntas frecuentes" son generales y usan solo valores de Ajustes (SITE los trae del build).
// Cada bloque aparece solo si hay datos.

/** "Efectivo y Transferencia" -> "efectivo y transferencia" (para usarlo a media oración). */
const enMinusculas = (t) => t.replace(/(^|, | y )(\p{Lu})(?=\p{Ll})/gu, (m, sep, l) => sep + l.toLowerCase());

/** Frase de entrega: recoger y, si está activo, domicilio (con la zona si está capturada). */
function fraseEntrega(SITE) {
  if (!SITE.domicilioActivo) return "Pasas a recogerlo a la tienda.";
  return `Pasas a recogerlo a la tienda o te lo llevamos a domicilio${SITE.zonaEntrega ? ` (${SITE.zonaEntrega})` : ""}; el envío depende de la zona.`;
}

/** Tres pasos generales, válidos para cualquier producto. */
function pasosComoPedir(SITE) {
  return [
    { t: "Elige tu diseño", d: "Pídelo tal cual o cuéntanos qué te gustaría cambiar." },
    { t: "Envíanos tu pedido", d: "Con la fecha y los detalles; te confirmamos el precio y la disponibilidad por WhatsApp." },
    { t: SITE.anticipo > 0 ? "Aparta tu fecha" : "Recíbelo",
      d: SITE.anticipo > 0
        ? `Con el ${SITE.anticipo}% de anticipo. ${SITE.domicilioActivo ? "Después lo recoges o te lo llevamos." : "Después pasas a recogerlo."}`
        : (SITE.domicilioActivo ? "Lo recoges en la tienda o te lo llevamos a domicilio." : "Pasas a recogerlo a la tienda.") },
  ];
}

/** Datos útiles desde Ajustes: anticipación, entrega y formas de pago (cada uno solo si hay dato). */
function datosUtiles(SITE) {
  const n = SITE.diasAnticipacion;
  return [
    Number.isInteger(n) && { icono: `<i class="fa fa-calendar"></i>`, t: "Anticipación", d: n > 0 ? `Pide con ${textoDias(n)} de anticipación como mínimo.` : "Recibimos pedidos para el mismo día." },
    { icono: SITE.domicilioActivo ? `<i class="fa fa-truck"></i>` : `<i class="fa fa-shopping-bag"></i>`, t: SITE.domicilioActivo ? "Recoger o a domicilio" : "Para recoger", d: fraseEntrega(SITE) },
    SITE.formasPago && { icono: `<i class="fa fa-credit-card"></i>`, t: "Formas de pago", d: `${SITE.formasPago}.` },
  ].filter(Boolean);
}

/** Preguntas frecuentes generales (texto plano: se usan en la página y en el JSON-LD FAQPage). */
export function preguntasFrecuentes(SITE) {
  const n = SITE.diasAnticipacion;
  const pago = [
    SITE.anticipo > 0 ? `Para apartar tu fecha pedimos un anticipo del ${SITE.anticipo}% del total.` : "",
    SITE.formasPago ? `Aceptamos ${enMinusculas(SITE.formasPago)}.` : "",
  ].filter(Boolean).join(" ");
  return [
    Number.isInteger(n) && {
      p: "¿Con cuánta anticipación debo hacer mi pedido?",
      r: n > 0
        ? `Te pedimos al menos ${textoDias(n)} de anticipación. Si lo necesitas antes, escríbenos por WhatsApp y te decimos si tenemos espacio.`
        : "Recibimos pedidos para el mismo día, según la disponibilidad. Escríbenos por WhatsApp para confirmarlo.",
    },
    {
      p: "¿Puedo pedir cambios al diseño?",
      r: "Sí. Cuéntanos qué te gustaría cambiar (colores, tamaño, mensaje u otros detalles) y te decimos si se puede y cuánto cuesta.",
    },
    {
      p: "¿Cuál es el precio final?",
      r: "El precio final depende del tamaño y los detalles que elijas. Te lo confirmamos por WhatsApp antes de que pagues.",
    },
    pago && { p: "¿Cómo aparto y pago mi pedido?", r: pago },
    { p: SITE.domicilioActivo ? "¿Entregan a domicilio?" : "¿Dónde recibo mi pedido?", r: SITE.domicilioActivo ? `Sí. ${fraseEntrega(SITE)}` : fraseEntrega(SITE) },
  ].filter(Boolean);
}

/** "Cómo pedir", "Datos útiles" y "Preguntas frecuentes" (iguales en todas las páginas de producto). */
function seccionesInfo(SITE) {
  const pasos = pasosComoPedir(SITE);
  const datos = datosUtiles(SITE);
  const faq = preguntasFrecuentes(SITE);
  return `
  <section class="product_section producto-info">
    <div class="container">
      <div class="row">
        <div class="col-lg-7 mb-4 mb-lg-0">
          <h2 class="boutique-category-title producto-info-titulo">Cómo pedir</h2>
          <ol class="producto-pasos">${pasos.map((x) => `
            <li><strong>${esc(x.t)}</strong> <span>${esc(x.d)}</span></li>`).join("")}
          </ol>
        </div>${datos.length ? `
        <div class="col-lg-5">
          <h2 class="boutique-category-title producto-info-titulo">Datos útiles</h2>
          <ul class="producto-datos">${datos.map((x) => `
            <li><span class="producto-datos-icono" aria-hidden="true">${x.icono}</span><span><strong>${esc(x.t)}</strong> ${esc(x.d)}</span></li>`).join("")}
          </ul>
        </div>` : ""}
      </div>${faq.length ? `
      <div class="producto-faq">
        <h2 class="boutique-category-title producto-info-titulo">Preguntas frecuentes</h2>${faq.map((f) => `
        <details>
          <summary>${esc(f.p)}<i class="fa fa-chevron-down"></i></summary>
          <p>${esc(f.r)}</p>
        </details>`).join("")}
      </div>` : ""}
    </div>
  </section>
`;
}

export function paginaProducto(item, catalogo, img, SITE) {
  const url = SITE.url + item.url;
  const desc = textoPlano(item.descripcion);
  let description = `${desc} Pídelo en Corazón de Coco, Cosamaloapan, Veracruz.`;
  if (description.length > 155) description = description.slice(0, 152).replace(/\s+\S*$/, "") + "…";
  const elegido = eleccion(item.presentaciones, item.sabores);
  const waTexto = mensajeWhatsapp(item.nombre, elegido);
  const opciones = htmlOpciones({ nombre: item.nombre, presentaciones: item.presentaciones, sabores: item.sabores, id: "producto" });
  const waUrl = enlaceWa(SITE.whatsapp, waTexto);
  const pedirDiseno = CATEGORIAS_PEDIR_DISENO.has(item.catSlug);
  const precio = textoPrecioDesde(item.precioDesde);

  const relacionados = catalogo.filter((p) => p.catSlug === item.catSlug && p.url !== item.url);
  const inicio = relacionados.findIndex((p) => p.nombre > item.nombre);
  const mostrar = [...relacionados.slice(Math.max(inicio, 0)), ...relacionados.slice(0, Math.max(inicio, 0))].slice(0, 4);

  const faq = preguntasFrecuentes(SITE);
  const jsonld = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Product",
        "@id": url + "#producto",
        name: item.nombre,
        description: desc,
        image: [SITE.url + item.ogImagen],
        category: item.categoria,
        url,
        brand: { "@type": "Brand", name: SITE.nombre },
        manufacturer: { "@type": "Bakery", name: SITE.nombre, url: SITE.url + "/" },
        // Una oferta por presentación; sin presentaciones, solo con "Precio desde" capturado (el final se cotiza)
        ...(item.presentaciones?.length
          ? { offers: item.presentaciones.map((x) => ({ "@type": "Offer", name: x.nombre, price: Number(x.precio).toFixed(2), priceCurrency: "MXN", url })) }
          : precio ? { offers: { "@type": "Offer", price: Number(item.precioDesde).toFixed(2), priceCurrency: "MXN", url } } : {}),
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Inicio", item: SITE.url + "/" },
          { "@type": "ListItem", position: 2, name: "Catálogo", item: SITE.url + "/catalogo" },
          { "@type": "ListItem", position: 3, name: item.categoria, item: `${SITE.url}/catalogo/${item.catSlug}` },
          { "@type": "ListItem", position: 4, name: item.nombre, item: url },
        ],
      },
      ...(faq.length ? [{
        "@type": "FAQPage",
        "@id": url + "#preguntas",
        mainEntity: faq.map((f) => ({ "@type": "Question", name: f.p, acceptedAnswer: { "@type": "Answer", text: f.r } })),
      }] : []),
    ],
  };

  const contenido = `<!-- Producto: ${esc(item.nombre)} -->
  <section class="app-store-hero">
    <div class="container">
      <div class="d-flex flex-column align-items-start">
        <nav aria-label="Ruta de navegación" class="store-greeting-kicker producto-breadcrumb">
          <a href="/">Inicio</a> <span aria-hidden="true">›</span>
          <a href="/catalogo">Catálogo</a> <span aria-hidden="true">›</span>
          <a href="/catalogo/${item.catSlug}">${esc(item.categoria)}</a> <span aria-hidden="true">›</span>
          <span aria-current="page">${esc(item.nombre)}</span>
        </nav>
        <h1 class="store-greeting-title">${esc(item.nombre)}</h1>
        <div class="app-chips-scroll w-100">
          <a href="/catalogo/${item.catSlug}" class="app-chip">
            <i class="fa fa-arrow-left"></i> Volver al catálogo
          </a>
          <a href="/disenar" class="app-chip">
            <i class="fa fa-magic"></i> Diseñar un pastel a medida
          </a>
        </div>
      </div>
    </div>
  </section>

  <section class="product_section producto-detalle" style="background-color: var(--color-white); padding: 25px 0 60px 0;">
    <div class="container">
      <div class="boutique-modal-body row align-items-center">
        <div class="col-md-6 d-flex align-items-center justify-content-center mb-4 mb-md-0">
          <div class="foto-con-sello">
            <div class="boutique-modal-img-wrapper producto-detalle-img" data-ampliar>
              ${img(item.imagen, { alt: item.nombre, lazy: false, prioridad: true, sizes: "(max-width: 767.98px) 260px, 320px" })}
            </div>${item.destacado ? `
            ${SELLO_FAVORITO}` : ""}
            ${botonAmpliar(item)}
          </div>
        </div>
        <div class="col-md-6 d-flex flex-column justify-content-center">${precio ? `
          <p class="producto-precio producto-precio-grande">${esc(precio)}</p>` : ""}
          <p class="boutique-modal-desc">${item.descripcion || ""}</p>${opciones}
          <p class="producto-detalle-nota">${NOTA_PRODUCTO} ${fraseAnticipacion(SITE.diasAnticipacion)}</p>
          <div class="boutique-modal-actions acciones-doble mt-4">${pedirDiseno ? `
            <a href="${esc(urlPedirDiseno(item))}" data-pedir-diseno class="btn-primary-custom boutique-pill-btn d-inline-flex align-items-center">
              <i class="fa fa-birthday-cake mr-2" style="font-size: 1.2rem;"></i> Pedir este diseño
            </a>` : ""}
            <a href="${waUrl}" target="_blank" rel="noopener" data-wa-origen="producto"${opciones ? " data-wa-opciones" : ""} class="${pedirDiseno ? "btn-outline-custom btn-sobre-blanco" : "btn-primary-custom"} boutique-pill-btn d-inline-flex align-items-center">
              <i class="fa fa-whatsapp mr-2" style="font-size: 1.2rem;"></i> Pedir por WhatsApp
            </a>
            <button type="button" data-accion="compartir" data-url="${esc(url)}" data-titulo="${esc(item.nombre)}" class="btn-outline-custom boutique-pill-btn btn-sobre-blanco d-inline-flex align-items-center">
              <i class="fa fa-share-alt mr-2" style="font-size: 1.2rem;"></i> Compartir
            </button>
          </div>
        </div>
      </div>
    </div>
  </section>
${seccionesInfo(SITE)}${mostrar.length ? `
  <section class="product_section" style="background-color: var(--c-brand-cream); padding: 40px 0 50px 0;">
    <div class="container">
      <div class="boutique-category-section">
        <div class="heading_container heading_center mb-5">
          <h2 class="boutique-category-title">También te puede gustar</h2>
        </div>
        <div class="row justify-content-center">${mostrar.map((p) => tarjetaProducto(p, img)).join("")}
        </div>
      </div>
    </div>
  </section>` : ""}`;

  return {
    contenido,
    meta: {
      title: `${item.nombre} | Corazón de Coco Cosamaloapan`,
      description,
      ruta: item.url,
      ogType: "product",
      twitterCard: "summary",
      ogImage: { path: item.ogImagen, width: 500, height: 500, alt: item.nombre },
      jsonld: `  <script type="application/ld+json">${JSON.stringify(jsonld)}</script>`,
    },
  };
}

// ------------------------------------------------------------------ Listados: /catalogo y /catalogo/<categoria>
/**
 * Una sola plantilla para el catálogo completo (categoria = null) y cada categoría: cabecera con ruta de navegación,
 * filtros (Catálogo completo + las categorías con productos visibles, el actual marcado), tarjetas dentro de
 * #catalogo y la vista rápida ({{> modal-producto}}). Las dos páginas cargan los mismos scripts (product.js y
 * visor.js, ver CATALOGO en site.config.mjs), así que tarjetas, modal y lupa funcionan igual en ambas.
 * cfg: { h1, title, description ({n} = número de diseños), intro }
 */
export function paginaListado(categoria, catalogo, img, SITE, cfg) {
  const items = categoria ? catalogo.filter((p) => p.categoria === categoria) : catalogo;
  const catSlug = categoria ? items[0].catSlug : null;
  const ruta = categoria ? `/catalogo/${catSlug}` : "/catalogo";
  const url = SITE.url + ruta;
  const categorias = [...new Map(catalogo.map((p) => [p.catSlug, p.categoria])).entries()];
  const description = cfg.description.replace("{n}", items.length);

  const migas = [
    { name: "Inicio", item: SITE.url + "/" },
    { name: "Catálogo", item: SITE.url + "/catalogo" },
    ...(categoria ? [{ name: categoria, item: url }] : []),
  ];
  const jsonld = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": url + "#pagina",
        name: cfg.h1,
        description,
        url,
        mainEntity: {
          "@type": "ItemList",
          numberOfItems: items.length,
          itemListElement: items.map((p, i) => ({ "@type": "ListItem", position: i + 1, name: p.nombre, url: SITE.url + p.url })),
        },
      },
      { "@type": "BreadcrumbList", itemListElement: migas.map((m, i) => ({ "@type": "ListItem", position: i + 1, ...m })) },
    ],
  };

  const filtro = (href, texto, activo) =>
    `<a href="${href}" class="app-chip${activo ? " active" : ""}"${activo ? ' aria-current="page"' : ""}>${esc(texto)}</a>`;
  const filtros = [filtro("/catalogo", "Catálogo completo", !categoria),
    ...categorias.map(([slug, nombre]) => filtro(`/catalogo/${slug}`, nombre, slug === catSlug)),
    // Acceso a Rebanadas del día: siempre visible (si hoy no hay, Inicio ya lo dice) y nunca es el filtro activo
    `<a href="/#antojos" class="app-chip app-chip-secundario"><i class="fa fa-cutlery"></i> Rebanadas del día</a>`].join(`
          `);

  const migasHtml = categoria
    ? `<a href="/">Inicio</a> <span aria-hidden="true">›</span>
          <a href="/catalogo">Catálogo</a> <span aria-hidden="true">›</span>
          <span aria-current="page">${esc(categoria)}</span>`
    : `<a href="/">Inicio</a> <span aria-hidden="true">›</span>
          <span aria-current="page">Catálogo</span>`;

  // Catálogo completo: un bloque por categoría con su título (enlace a la categoría). Categoría: una sola rejilla.
  const tarjetas = categoria
    ? `
        <div class="boutique-category-section">
          <h2 class="sr-only">${items.length} diseños de ${esc(categoria.toLowerCase())}</h2>
          <div class="row">${items.map((p, i) => tarjetaProducto(p, img, { lazy: i !== 0, prioridad: i === 0 })).join("")}
          </div>
        </div>`
    : renderCatalogo(catalogo, img);

  const contenido = `<!-- ${categoria ? `Categoría: ${esc(categoria)}` : "Catálogo completo"} -->
  <section class="app-store-hero">
    <div class="container">
      <div class="d-flex flex-column align-items-start">
        <nav aria-label="Ruta de navegación" class="store-greeting-kicker producto-breadcrumb">
          ${migasHtml}
        </nav>
        <h1 class="store-greeting-title">${esc(cfg.h1)}</h1>${cfg.intro ? `
        <p class="store-greeting-subtitle">${esc(cfg.intro)}</p>` : ""}
        <nav class="app-chips-scroll w-100" aria-label="Categorías del catálogo">
          ${filtros}
        </nav>
      </div>
    </div>
  </section>

  <section class="product_section" style="background-color: var(--color-white); padding: 25px 0 60px 0;">
    <div class="container">
      <div id="catalogo">${tarjetas}
      </div>
      <div class="text-center mt-4">
        <a href="/disenar" class="btn-primary-custom">
          <i class="fa fa-magic"></i> ¿Buscas otro diseño? Cotiza tu pastel a medida
        </a>
      </div>
    </div>
  </section>

  {{> modal-producto}}`;

  return {
    contenido,
    meta: {
      title: cfg.title,
      description,
      ruta,
      ...(categoria ? { ogImage: { path: items[0].ogImagen, width: 500, height: 500, alt: items[0].nombre }, twitterCard: "summary" } : {}),
      jsonld: `  <script type="application/ld+json">${JSON.stringify(jsonld)}</script>`,
    },
  };
}

// ------------------------------------------------------------------ Datos de Supabase -> formato de las plantillas
/**
 * Productos visibles agrupados en el orden de sus categorías (mismo formato que prepararCatalogo).
 * Dentro de cada categoría, los destacados ("Favorito") van primero; el resto conserva su orden.
 */
export function catalogoDesdeSupabase(categorias, productos) {
  const lista = [];
  for (const cat of categorias) {
    const deCategoria = productos.filter((x) => x.categoria_id === cat.id);
    for (const p of [...deCategoria.filter((x) => x.destacado), ...deCategoria.filter((x) => !x.destacado)]) {
      if (!p.foto) { console.warn(`  Aviso: "${p.nombre}" no tiene foto; no se publica hasta que la tenga.`); continue; }
      const presentaciones = normalizarPresentaciones(p.presentaciones);
      lista.push({
        nombre: p.nombre, descripcion: p.descripcion || "", etiqueta: p.etiqueta || null, imagen: p.foto,
        // Con presentaciones, «Desde» es la más barata; si no, el precio capturado a mano
        precioDesde: precioDesdeDe(presentaciones, p.precio_desde ?? null),
        presentaciones, sabores: normalizarSabores(p.sabores),
        destacado: !!p.destacado, categoria: cat.nombre, catSlug: cat.slug, slug: p.slug,
        url: `/catalogo/${cat.slug}/${p.slug}`,
      });
    }
  }
  return lista;
}

/** Rebanadas publicadas en el formato de las tarjetas (el id es la "clave" que usa la bandeja). */
export function rebanadasComoAntojos(rebanadas) {
  return rebanadas
    .filter((r) => { if (!r.foto) console.warn(`  Aviso: la rebanada "${r.nombre}" no tiene foto; no se muestra.`); return !!r.foto; })
    .map(rebanadaPublica);
}

/** Textos SEO de cada categoría: los de Supabase y, si faltan, los de respaldo del sitio. */
export function textosCategoria(cat, respaldo = {}) {
  return {
    h1: cat.h1 || respaldo.h1 || `${cat.nombre} en Cosamaloapan`,
    title: cat.titulo_seo || respaldo.title || `${cat.nombre} en Cosamaloapan | Corazón de Coco`,
    description: cat.descripcion_seo || respaldo.description || `{n} diseños de ${cat.nombre.toLowerCase()} hechos en Cosamaloapan, Veracruz. Cotiza por WhatsApp.`,
    intro: cat.intro || respaldo.intro || "",
  };
}

/** Página mínima que lleva a otra URL (redirección registrada en Supabase). */
export function paginaRedireccion(destino, SITE) {
  const url = esc(destino);
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Esta página cambió de dirección | Corazón de Coco</title>
<meta name="robots" content="noindex">
<link rel="canonical" href="${esc(SITE.url + destino)}">
<meta http-equiv="refresh" content="0; url=${url}">
</head>
<body>
<p>Esta página cambió de dirección: <a href="${url}">ir a la página nueva</a>.</p>
</body>
</html>
`;
}
