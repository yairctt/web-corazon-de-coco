// Configuración del sitio: datos del negocio y páginas que genera el build.
export const SITE = {
  url: "https://www.corazondcoco.com",
  nombre: "Corazón de Coco",
  whatsapp: "5212881409816",
  ogImage: { path: "/images/og-corazon-de-coco.jpg", width: 1200, height: 630, alt: "Pastel con frutos frescos de Corazón de Coco, Cosamaloapan" },
};

// Orden de las hojas de estilo (se concatenan en este orden, igual que el <head> original).
// "@iconos" = CSS de Font Awesome generado por scripts/lib/iconos.mjs (fuente de métricas + sprite SVG).
export const CSS_FILES = ["fuentes.css", "bootstrap.css", "@iconos", "style.css", "responsive.css", "reposteria-luxury.css"];

// Scripts comunes a todas las páginas (en orden) + los propios de cada página.
// Se cargan con defer en el <head>. No se usa jQuery ni el JS de Bootstrap (no hay componentes que lo necesiten).
export const JS_COMUNES = ["custom.js", "antojos.js"];

export const PAGINAS = [
  {
    archivo: "index",
    ruta: "/",
    title: "Corazón de Coco | Pasteles y Repostería en Cosamaloapan, Veracruz",
    description: "Pasteles personalizados, rebanadas del día, cupcakes y mesas de postres en Cosamaloapan, Veracruz. Haz tu pedido fácil por WhatsApp.",
    dock: "inicio",
    headExtra: ["jsonld-bakery"],
  },
  {
    archivo: "product",
    ruta: "/product",
    title: "Catálogo de Pasteles y Postres | Corazón de Coco Cosamaloapan",
    description: "Más de 75 diseños de pasteles temáticos, cupcakes, fresas y mesas de postres hechos en Cosamaloapan, Veracruz. Cotiza tu favorito por WhatsApp.",
    dock: "catalogo",
    scripts: ["product.js"],
  },
  {
    archivo: "disenar",
    ruta: "/disenar",
    title: "Diseña tu Pastel Personalizado | Corazón de Coco Cosamaloapan",
    description: "Elige tamaño, bizcocho, relleno y dedicatoria de tu pastel y envía tu solicitud de cotización por WhatsApp. Repostería en Cosamaloapan, Ver.",
    dock: "disenar",
    scripts: ["builder.js"],
  },
  {
    archivo: "about",
    ruta: "/about",
    title: "Nuestra Historia | Corazón de Coco, Repostería en Cosamaloapan",
    description: "Conoce Corazón de Coco: repostería artesanal y pasteles personalizados hechos con dedicación en Cosamaloapan, Veracruz.",
    dock: "menu",
  },
  {
    archivo: "contact",
    ruta: "/contact",
    title: "Contacto y Pedidos | Corazón de Coco Cosamaloapan, Veracruz",
    description: "Pide tus pasteles y postres en Cosamaloapan, Veracruz. Escríbenos por WhatsApp al 288 140 9816 o síguenos en Instagram y Facebook.",
    dock: "menu",
  },
];

// Fuentes que se precargan en el <head> (la del H1: Dancing Script)
export const FUENTES_PRECARGA = ["dancing-script-latin.woff2"];
