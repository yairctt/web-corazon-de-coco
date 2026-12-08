// Configuración del sitio: datos del negocio y páginas que genera el build.
// Referencias de los proyectos de Supabase (no son secretas: aparecen en el HTML publicado).
// El build de Production en Vercel se detiene si no usa la de producción.
export const SUPABASE_REF = { produccion: "ftfzhrvmawzohysfmocb", dev: "jphqquazgszfofqcenjx" };

export const SITE = {
  url: "https://www.corazondcoco.com",
  nombre: "Corazón de Coco",
  // Correo de contacto público (el mismo del pie de página); se usa en el aviso de privacidad
  correoContacto: "aurachavezfri@gmail.com",
  ogImage: { path: "/images/og-corazon-de-coco.jpg", width: 1200, height: 630, alt: "Pastel con frutos frescos de Corazón de Coco, Cosamaloapan" },
};

// Orden de las hojas de estilo (se concatenan en este orden, igual que el <head> original).
// "@iconos" = CSS de Font Awesome generado por scripts/lib/iconos.mjs (fuente de métricas + sprite SVG).
export const CSS_FILES = ["fuentes.css", "bootstrap.css", "@iconos", "style.css", "responsive.css", "reposteria-luxury.css"];

// Scripts comunes a todas las páginas (en orden) + los propios de cada página.
// Se cargan con defer en el <head>. No se usa jQuery ni el JS de Bootstrap (no hay componentes que lo necesiten).
export const JS_COMUNES = ["analitica.js", "custom.js", "antojos.js", "en-vivo.js"];

// Scripts que NO se cargan al abrir la página: se descargan al usarse (su URL va en un <meta>).
//   pedido.js -> formulario de pedido (bandeja y cotizador), meta "cdc-js-pedido"
export const JS_BAJO_DEMANDA = ["pedido.js"];

// Catálogo completo (/catalogo) y páginas de categoría (/catalogo/<categoria>): las genera la misma plantilla
// (paginaListado en scripts/lib/contenido.mjs) con los mismos scripts: tarjetas, vista rápida y visor de fotos.
export const CATALOGO = {
  h1: "Nuestro catálogo",
  title: "Catálogo de pasteles y postres | Corazón de Coco Cosamaloapan",
  description: "Más de 75 diseños de pasteles temáticos, cupcakes, fresas y mesas de postres hechos en Cosamaloapan, Veracruz. Cotiza tu favorito por WhatsApp.",
  intro: "Explora nuestros pasteles temáticos, postres enteros y creaciones exclusivas de alta repostería.",
  scripts: ["opciones-producto.js", "product.js", "visor.js"],
};

// Cada página se genera en dist/<salida> (por defecto <archivo>.html; con cleanUrls se sirve sin .html)
export const PAGINAS = [
  {
    archivo: "index",
    ruta: "/",
    title: "Corazón de Coco | Pasteles y repostería en Cosamaloapan, Veracruz",
    description: "Pasteles personalizados, rebanadas del día, cupcakes y mesas de postres en Cosamaloapan, Veracruz. Haz tu pedido fácil por WhatsApp.",
    dock: "inicio",
    headExtra: ["jsonld-bakery"],
  },
  {
    archivo: "disenar",
    ruta: "/disenar",
    title: "Diseña tu pastel personalizado | Corazón de Coco Cosamaloapan",
    description: "Elige tamaño, bizcocho, relleno y dedicatoria de tu pastel y envía tu solicitud de cotización por WhatsApp. Repostería en Cosamaloapan, Ver.",
    dock: "disenar",
    scripts: ["builder.js"],
  },
  {
    archivo: "nosotros",
    ruta: "/nosotros",
    title: "Nuestra historia | Corazón de Coco, repostería en Cosamaloapan",
    description: "Conoce Corazón de Coco: repostería artesanal y pasteles personalizados hechos con dedicación en Cosamaloapan, Veracruz.",
    dock: "menu",
  },
  {
    archivo: "contacto",
    ruta: "/contacto",
    title: "Contacto y pedidos | Corazón de Coco Cosamaloapan, Veracruz",
    description: "Pide tus pasteles y postres en Cosamaloapan, Veracruz. Escríbenos por WhatsApp al {telefono} o síguenos en Instagram y Facebook.",
    dock: "menu",
  },
  {
    // Seguimiento de un pedido: /pedido/<token> (vercel.mjs la reescribe a esta página). Privada: noindex, sin
    // Analytics, fuera del sitemap y sin referer hacia otros sitios.
    archivo: "pedido",
    ruta: "/pedido",
    title: "Tu pedido | Corazón de Coco",
    description: "Estado de tu pedido en Corazón de Coco.",
    dock: "menu",
    scripts: ["seguimiento.js"],
    privada: true,
  },
  {
    archivo: "aviso-de-privacidad",
    ruta: "/aviso-de-privacidad",
    title: "Aviso de privacidad | Corazón de Coco Cosamaloapan",
    description: "Qué datos personales pide Corazón de Coco al recibir un pedido, para qué los usa, cuánto tiempo los guarda y cómo ejercer tus derechos ARCO.",
    dock: "menu",
  },
];

// Fuentes que se precargan en el <head> (la del H1: Dancing Script)
export const FUENTES_PRECARGA = ["dancing-script-latin.woff2"];

// Páginas por categoría (/catalogo/<categoria>). La clave es el nombre de la categoría en productos.json.
// title <= 60 caracteres aprox.; description <= 155 ({n} = número de productos de la categoría).
export const CATEGORIAS = {
  "Pasteles": {
    h1: "Pasteles personalizados en Cosamaloapan",
    title: "Pasteles personalizados en Cosamaloapan | Corazón de Coco",
    description: "{n} diseños de pasteles temáticos y personalizados para cumpleaños, aniversarios, bautizos y más en Cosamaloapan, Veracruz. Cotiza por WhatsApp.",
    intro: "Pasteles hechos a la medida para cada celebración: temáticos, vintage, con flores naturales o de varios pisos.",
  },
  "Mesas de Postres": {
    h1: "Mesas de postres en Cosamaloapan",
    title: "Mesas de postres en Cosamaloapan | Corazón de Coco",
    description: "Mesas de postres dulces y saladas para bodas, XV años y eventos en Cosamaloapan, Veracruz. Mira nuestros montajes y cotiza el tuyo por WhatsApp.",
    intro: "Montajes de postres dulces y salados para bodas, XV años, cumpleaños y eventos de empresa.",
  },
  "Cupcakes": {
    h1: "Cupcakes personalizados en Cosamaloapan",
    title: "Cupcakes personalizados en Cosamaloapan | Corazón de Coco",
    description: "Cupcakes decorados, torres de cupcakes y combos con mini pastel para tus celebraciones en Cosamaloapan, Veracruz. Cotiza por WhatsApp.",
    intro: "Cupcakes decorados a mano, torres y combos con mini pastel para regalar o compartir.",
  },
  "Postres Enteros": {
    h1: "Postres enteros en Cosamaloapan",
    title: "Postres enteros en Cosamaloapan | Corazón de Coco",
    description: "Cheesecakes, pay de queso, flanes, red velvet, chocoflan y brownies enteros para compartir en Cosamaloapan, Veracruz. Pide por WhatsApp.",
    intro: "Cheesecakes, flanes, pays y pasteles clásicos enteros para tu reunión o sobremesa.",
  },
  "Fresas": {
    h1: "Fresas decoradas en Cosamaloapan",
    title: "Fresas decoradas en Cosamaloapan | Corazón de Coco",
    description: "Fresas con brillo, con mazapán y personalizadas para regalo o eventos en Cosamaloapan, Veracruz. Cotiza tus fresas decoradas por WhatsApp.",
    intro: "Fresas seleccionadas con acabados comestibles, ideales para regalo o para la mesa de tu evento.",
  },
};
