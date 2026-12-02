// Generación de contenido pre-renderizado: rebanadas del día, catálogo y páginas de producto.
// `img(ruta, opciones)` es la función que devuelve el HTML de una imagen (la provee build.mjs).

export const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const textoPlano = (html) => String(html).replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
export const rutaAbs = (r) => (r.startsWith("/") ? r : "/" + r);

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
  return antojos.map((item, idx) => {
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
        <div class="rebanada-card w-100 ${disponible ? "" : "rebanada-agotada"}" style="position: relative;" data-antojo-id="${id}" data-nombre="${esc(item.nombre)}" data-precio="${esc(item.precio)}" data-imagen="${esc(item.imagenEstable || rutaAbs(item.imagen))}">
          ${overlay}
          <span class="${badgeClass}">${esc(item.badge || "Del día")}</span>

          <div class="pastry-circle-frame compact">
            ${img(item.imagen, { alt: item.nombre, lazy: idx !== 0, prioridad: idx === 0, sizes: "(max-width: 380px) 82px, (max-width: 767.98px) 96px, 180px" })}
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
  }).join("");
}

// ------------------------------------------------------------------ Tarjeta y catálogo
export function tarjetaProducto(item, img, { lazy = true, prioridad = false } = {}) {
  const badge = item.etiqueta ? `<span class="boutique-badge">${esc(item.etiqueta)}</span>` : "";
  return `
          <div class="col-6 col-md-4 col-lg-3 mb-4 px-2">
            <a class="boutique-product-card" href="${item.url}" data-nombre="${esc(item.nombre)}" data-imagen="${esc(item.imagenEstable || rutaAbs(item.imagen))}" data-descripcion="${esc(item.descripcion || "")}">
              <div class="boutique-badge-container">
                ${badge}
                <div class="boutique-product-img-wrapper">
                  ${img(item.imagen, { alt: "", lazy, prioridad, sizes: "(max-width: 767.98px) 175px, 220px" })}
                </div>
              </div>
              <div class="boutique-product-info text-center mt-3">
                <h3 class="product-name" style="font-size: 1.1rem; color: var(--color-dark); font-weight: 600; margin-bottom: 5px;">${esc(item.nombre)}</h3>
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

// ------------------------------------------------------------------ Página de producto
export function paginaProducto(item, catalogo, img, SITE) {
  const url = SITE.url + item.url;
  const desc = textoPlano(item.descripcion);
  let description = `${desc} Pídelo en Corazón de Coco, Cosamaloapan, Veracruz.`;
  if (description.length > 155) description = description.slice(0, 152).replace(/\s+\S*$/, "") + "…";
  const waTexto = `¡Hola! Me gustaría cotizar el producto: ${item.nombre} (vía web - producto)`;
  const waUrl = `https://wa.me/${SITE.whatsapp}?text=${encodeURIComponent(waTexto)}`;

  const relacionados = catalogo.filter((p) => p.catSlug === item.catSlug && p.url !== item.url);
  const inicio = relacionados.findIndex((p) => p.nombre > item.nombre);
  const mostrar = [...relacionados.slice(Math.max(inicio, 0)), ...relacionados.slice(0, Math.max(inicio, 0))].slice(0, 4);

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
          <div class="boutique-modal-img-wrapper producto-detalle-img">
            ${img(item.imagen, { alt: item.nombre, lazy: false, prioridad: true, sizes: "(max-width: 767.98px) 260px, 320px" })}
          </div>
        </div>
        <div class="col-md-6 d-flex flex-column justify-content-center">
          <p class="boutique-modal-desc">${item.descripcion || ""}</p>
          <p class="producto-detalle-nota">Cada pastel se hace a la medida: te enviamos la cotización por WhatsApp. Pedidos con 3 días de anticipación.</p>
          <div class="boutique-modal-actions mt-4">
            <a href="${waUrl}" target="_blank" rel="noopener" data-wa-origen="producto" class="btn-primary-custom boutique-pill-btn d-inline-flex align-items-center">
              <i class="fa fa-whatsapp mr-2" style="font-size: 1.2rem;"></i> Pedir por WhatsApp
            </a>
          </div>
        </div>
      </div>
    </div>
  </section>
${mostrar.length ? `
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

// ------------------------------------------------------------------ Página de categoría
/** /catalogo/<categoria>: H1 propio, breadcrumb, chips a las demás categorías y sus tarjetas. */
export function paginaCategoria(categoria, catalogo, img, SITE, cfg) {
  const items = catalogo.filter((p) => p.categoria === categoria);
  const catSlug = items[0].catSlug;
  const ruta = `/catalogo/${catSlug}`;
  const url = SITE.url + ruta;
  const categorias = [...new Map(catalogo.map((p) => [p.catSlug, p.categoria])).entries()];

  const jsonld = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": url + "#pagina",
        name: cfg.h1,
        description: cfg.description.replace("{n}", items.length),
        url,
        mainEntity: {
          "@type": "ItemList",
          numberOfItems: items.length,
          itemListElement: items.map((p, i) => ({ "@type": "ListItem", position: i + 1, name: p.nombre, url: SITE.url + p.url })),
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Inicio", item: SITE.url + "/" },
          { "@type": "ListItem", position: 2, name: "Catálogo", item: SITE.url + "/catalogo" },
          { "@type": "ListItem", position: 3, name: categoria, item: url },
        ],
      },
    ],
  };

  const chips = categorias.map(([slug, nombre]) =>
    `<a href="/catalogo/${slug}" class="app-chip${slug === catSlug ? " active" : ""}"${slug === catSlug ? ' aria-current="page"' : ""}>${esc(nombre)}</a>`).join("\n          ");

  const contenido = `<!-- Categoría: ${esc(categoria)} -->
  <section class="app-store-hero">
    <div class="container">
      <div class="d-flex flex-column align-items-start">
        <nav aria-label="Ruta de navegación" class="store-greeting-kicker producto-breadcrumb">
          <a href="/">Inicio</a> <span aria-hidden="true">›</span>
          <a href="/catalogo">Catálogo</a> <span aria-hidden="true">›</span>
          <span aria-current="page">${esc(categoria)}</span>
        </nav>
        <h1 class="store-greeting-title">${esc(cfg.h1)}</h1>
        <p class="store-greeting-subtitle">${esc(cfg.intro)}</p>
        <div class="app-chips-scroll w-100">
          <a href="/catalogo" class="app-chip">
            <i class="fa fa-arrow-left"></i> Catálogo completo
          </a>
          ${chips}
        </div>
      </div>
    </div>
  </section>

  <section class="product_section" style="background-color: var(--color-white); padding: 25px 0 60px 0;">
    <div class="container">
      <div class="boutique-category-section">
        <h2 class="sr-only">${items.length} diseños de ${esc(categoria.toLowerCase())}</h2>
        <div class="row">${items.map((p, i) => tarjetaProducto(p, img, { lazy: i !== 0, prioridad: i === 0 })).join("")}
        </div>
      </div>
      <div class="text-center mt-4">
        <a href="/disenar" class="btn-primary-custom">
          <i class="fa fa-magic"></i> ¿Buscas otro diseño? Cotiza tu pastel a medida
        </a>
      </div>
    </div>
  </section>`;

  return {
    contenido,
    meta: {
      title: cfg.title,
      description: cfg.description.replace("{n}", items.length),
      ruta,
      ogImage: { path: items[0].ogImagen, width: 500, height: 500, alt: items[0].nombre },
      twitterCard: "summary",
      jsonld: `  <script type="application/ld+json">${JSON.stringify(jsonld)}</script>`,
    },
  };
}

// ------------------------------------------------------------------ Datos de Supabase -> formato de las plantillas
/** Productos visibles agrupados en el orden de sus categorías (mismo formato que prepararCatalogo). */
export function catalogoDesdeSupabase(categorias, productos) {
  const lista = [];
  for (const cat of categorias) {
    for (const p of productos.filter((x) => x.categoria_id === cat.id)) {
      if (!p.foto) { console.warn(`  Aviso: "${p.nombre}" no tiene foto; no se publica hasta que la tenga.`); continue; }
      lista.push({
        nombre: p.nombre, descripcion: p.descripcion || "", etiqueta: p.etiqueta || null, imagen: p.foto,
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
    .map((r) => ({
      id: r.clave, nombre: r.nombre, descripcion: r.descripcion || "", precio: Number(r.precio),
      imagen: r.foto, badge: r.etiqueta || null, esHot: !!r.resaltada, disponible: r.disponible !== false,
    }));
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
