// Build del sitio Corazón de Coco: genera dist/ listo para Vercel.
//   node scripts/build.mjs           -> build de producción
//   node scripts/build.mjs --rapido  -> igual pero sin minificar HTML (para desarrollo)
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import * as esbuild from "esbuild";
import { PurgeCSS } from "purgecss";
import { minify as minificarHtml } from "html-minifier-terser";
import sharp from "sharp";
import { SITE, CSS_FILES, JS_COMUNES, JS_BAJO_DEMANDA, PAGINAS, FUENTES_PRECARGA, CATEGORIAS, CATALOGO } from "./site.config.mjs";
import {
  renderAntojos, renderFavoritos, renderTemporadas, temporadasInicio, paginaProducto, paginaListado, paginaRedireccion,
  catalogoDesdeSupabase, rebanadasComoAntojos, textosCategoria, esc as escHtml, CATEGORIAS_PEDIR_DISENO,
} from "./lib/contenido.mjs";
import { crearIconos } from "./lib/iconos.mjs";
import { crearImagenes } from "./lib/imagenes.mjs";
import { fuenteDatos, leerContenido, urlFoto } from "./lib/datos.mjs";
import { construirPanel } from "./lib/panel.mjs";
import { lineasHorario, openingHours } from "../src/js/comun/horario.mjs";
import { numeroWa, enlaceTel, telefonoVisible, telefonoCorto } from "../src/js/comun/whatsapp.cjs";
import { CLAVES_TAMANO, precioTamano } from "../src/js/comun/tamanos.mjs";
import {
  textoTopbar, estadoRebanadas, SUBTITULO_REBANADAS, htmlSinRebanadas,
  htmlPromos, promoVigente, firmaRebanadas, firmaPromos, rebanadasVisibles, textoMetodosPago, textoPrecioDesde, tituloFechaEvento,
} from "../src/js/comun/sitio.mjs";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");
const SRC = path.join(ROOT, "src");
const RAPIDO = process.argv.includes("--rapido");
const t0 = Date.now();

// ---------------------------------------------------------------- utilidades
const leer = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
// dist/ no se borra al empezar (en Windows/OneDrive los archivos recién escritos quedan bloqueados un rato):
// cada archivo se escribe solo si su contenido cambió y al final se eliminan los que sobran de builds anteriores.
const generados = new Set();
function escribir(p, data) {
  const destino = path.resolve(p);
  generados.add(destino);
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
  if (fs.existsSync(destino) && fs.statSync(destino).size === buf.length && fs.readFileSync(destino).equals(buf)) return;
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, buf);
}
const hash = (buf) => crypto.createHash("sha256").update(buf).digest("hex").slice(0, 10);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Escribe un archivo con hash en dist/assets/<carpeta>/ y devuelve su URL pública. */
function emitirAsset(carpeta, nombreBase, ext, buf) {
  const nombre = `${nombreBase}.${hash(buf)}.${ext}`;
  escribir(path.join(DIST, "assets", carpeta, nombre), buf);
  return `/assets/${carpeta}/${nombre}`;
}

function copiarDir(origen, destino, filtro = () => true) {
  if (!fs.existsSync(origen)) return;
  for (const e of fs.readdirSync(origen, { withFileTypes: true })) {
    const o = path.join(origen, e.name), d = path.join(destino, e.name);
    if (e.isDirectory()) copiarDir(o, d, filtro);
    else if (filtro(e.name, o)) escribir(d, fs.readFileSync(o));
  }
}

// Plantillas mínimas: {{> parcial}}, {{{crudo}}}, {{escapado}}
const parciales = {};
const parcial = (n) => (parciales[n] ??= leer(path.join(SRC, "partials", `${n}.html`)).replace(/\n$/, ""));
function render(tpl, vars = {}) {
  return tpl
    .replace(/\{\{>\s*([\w-]+)\s*\}\}/g, (_, n) => render(parcial(n), vars))
    .replace(/\{\{\{\s*([\w-]+)\s*\}\}\}/g, (_, k) => vars[k] ?? "")
    .replace(/\{\{\s*([\w-]+)\s*\}\}/g, (_, k) => esc(vars[k] ?? ""));
}

// ---------------------------------------------------------------- 1. limpiar y copiar estáticos
/** Borra de dist/ lo que no generó este build. Si OneDrive tiene algo bloqueado, avisa y sigue. */
function borrarSobrantes() {
  const bloqueados = [];
  const recorrer = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        recorrer(p);
        if (!fs.readdirSync(p).length) { try { fs.rmdirSync(p); } catch { /* bloqueada: queda vacía */ } }
      } else if (!generados.has(path.resolve(p))) {
        try { fs.rmSync(p, { force: true, maxRetries: 5, retryDelay: 200 }); } catch { bloqueados.push(path.relative(DIST, p)); }
      }
    }
  };
  recorrer(DIST);
  if (bloqueados.length) console.warn(`  Aviso: ${bloqueados.length} archivo(s) viejo(s) de dist/ siguen bloqueados por Windows/OneDrive y no se borraron (en Vercel no pasa).`);
}
fs.mkdirSync(DIST, { recursive: true });
copiarDir(path.join(ROOT, "public"), DIST);

// Logo de los correos: PNG 2x en ruta fija (los correos enviados lo siguen pidiendo aunque cambie el build)
{
  const { LOGO_CORREO } = createRequire(import.meta.url)("../api/_lib/logo-correo.js");
  const png = await sharp(path.join(ROOT, "images", "Logo.png"))
    .resize(LOGO_CORREO.pixeles, LOGO_CORREO.pixeles, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 9, palette: true, quality: 90, effort: 10 }).toBuffer();
  const m = await sharp(png).metadata();
  if (m.width !== LOGO_CORREO.pixeles || m.height !== LOGO_CORREO.pixeles || m.format !== "png") throw new Error("El logo de los correos no salió de 240×240 en PNG");
  escribir(path.join(DIST, LOGO_CORREO.archivo), png);
}

// ---------------------------------------------------------------- Datos (Supabase)
// productos.json y data/antojos.json quedan en el repo solo como semilla de respaldo; el build ya no los lee.
const fuente = fuenteDatos();
const datos = await leerContenido(fuente);
const catalogo = catalogoDesdeSupabase(datos.categorias, datos.productos);
const antojos = rebanadasComoAntojos(rebanadasVisibles(datos.rebanadas, datos.ajustes));
const ajustes = datos.ajustes;
// WhatsApp del negocio (Ajustes del panel) para todos los enlaces wa.me del sitio; en-vivo.js lo actualiza
const waNumero = numeroWa(ajustes.whatsapp);
const diasAnticipacion = Number.isInteger(ajustes.dias_anticipacion) ? ajustes.dias_anticipacion : 3;
// Página de producto: "Cómo pedir", "Datos útiles" y "Preguntas frecuentes" usan estos ajustes (se toman en el
// build: publicar el catálogo los actualiza)
const sitio = {
  ...SITE, whatsapp: waNumero, diasAnticipacion,
  domicilioActivo: ajustes.domicilio_activo !== false,
  zonaEntrega: String(ajustes.zona_entrega || "").trim(),
  formasPago: textoMetodosPago(ajustes.metodos_pago),
  anticipo: Number.isInteger(ajustes.anticipo_porcentaje) ? ajustes.anticipo_porcentaje : 0,
};
const textosPorCategoria = Object.fromEntries(datos.categorias.map((c) => [c.nombre, textosCategoria(c, CATEGORIAS[c.nombre])]));
console.log(`Contenido desde Supabase (${fuente.nombre}): ${catalogo.length} productos, ${antojos.length} rebanadas, ${datos.redirecciones.length} redirecciones`);

// Valores de ajustes que se pre-renderizan en todas las páginas (el sitio los actualiza en vivo)
// Política de seguridad de contenido (CSP). Va en <meta> porque el dominio de Supabase depende del entorno;
// frame-ancestors y el resto de cabeceras de seguridad están en vercel.mjs.
const hostSupabase = new URL(fuente.url).origin;
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://www.googletagmanager.com https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline'", // el HTML usa atributos style="" (quitarlos cambiaría el diseño)
  `img-src 'self' data: blob: ${hostSupabase} https://www.googletagmanager.com https://*.google-analytics.com https://www.google.com`,
  "font-src 'self' data:",
  `connect-src 'self' ${hostSupabase} https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://www.google.com`,
  "frame-src https://challenges.cloudflare.com", // solo el recuadro anti-robots de Turnstile
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "upgrade-insecure-requests",
].join("; ");

const varsGlobales = {
  csp: CSP,
  avisoTopbar: textoTopbar(ajustes),
  horarioHtml: lineasHorario(ajustes.horario).map(escHtml).join("<br>"),
  openingHoursJson: JSON.stringify(openingHours(ajustes.horario)),
  supabaseUrl: fuente.url,
  supabaseClave: fuente.clave,
  turnstileClave: fuente.turnstile,
  correoContacto: SITE.correoContacto,
  waNumero,
  // Teléfono (top bar, pie, contacto y JSON-LD): el mismo número de Ajustes
  telHref: enlaceTel(ajustes.whatsapp),
  telTexto: telefonoVisible(ajustes.whatsapp),
  tituloFecha: tituloFechaEvento(diasAnticipacion),
  diasAnticipacion: String(diasAnticipacion),
  formasPago: textoMetodosPago(ajustes.metodos_pago),
  formasPagoOculto: textoMetodosPago(ajustes.metodos_pago) ? "" : " hidden",
  // /disenar: "Desde $X" en cada tamaño con precio en Ajustes ({{precio_mini}}, {{{precioOculto_mini}}}, …)
  ...Object.fromEntries(CLAVES_TAMANO.flatMap((k) => {
    const texto = textoPrecioDesde(precioTamano(ajustes.precios_desde, k));
    return [[`precio_${k}`, texto], [`precioOculto_${k}`, texto ? "" : " hidden"]];
  })),
  jsPedido: "", // se completa al emitir los scripts
  cssPedido: "",
};
const promosVigentes = datos.promociones.filter((p) => promoVigente(p));

// ---------------------------------------------------------------- Fotos: AVIF + WebP 400w/800w con hash
const imagenes = crearImagenes({
  root: ROOT, dist: DIST, emitirAsset, escribir,
  cacheDir: path.join(ROOT, "node_modules", ".cache", "cdc-imagenes"),
  urlRemota: (ruta) => urlFoto(fuente, ruta),
});
const fotosEnPaginas = fs.readdirSync(path.join(SRC, "pages"))
  .flatMap((f) => [...leer(path.join(SRC, "pages", f)).matchAll(/<img src="\/?(images\/[^"]+\.webp)"/g)].map((m) => m[1]));
await imagenes.procesarTodas([
  ...antojos.map((a) => a.imagen), ...catalogo.map((p) => p.imagen), ...fotosEnPaginas,
  ...promosVigentes.filter((p) => p.foto).map((p) => p.foto),
]);
// Ruta estable /images/<nombre>.webp de cada foto (la usan la bandeja, el modal y las imágenes para redes)
for (const x of [...catalogo, ...antojos]) x.imagenEstable = imagenes.info.get(x.imagen).estable;
// Foto grande de cada producto para el visor con zoom (página del producto y vista rápida)
for (const p of catalogo) p.fotoGrande = imagenes.info.get(p.imagen).grande;

/** HTML de una foto de producto: <picture> con AVIF/WebP y srcset. */
const img = (ruta, opciones) => imagenes.picture(ruta, opciones);

/** Convierte las <img src="images/….webp"> escritas a mano en las páginas en <picture> (usa su atributo sizes). */
function fotosEstaticas(html) {
  return html.replace(/<img src="\/?(images\/[^"]+\.webp)"([^>]*)>/g, (m, ruta, resto) => {
    const at = (n) => (resto.match(new RegExp(`\\s${n}="([^"]*)"`)) || [])[1];
    return img(ruta, { alt: at("alt"), sizes: at("sizes") || "100vw", lazy: /loading="lazy"/.test(resto), extra: at("style") ? `style="${at("style")}"` : "" });
  });
}

// Imagen para redes sociales de cada producto (JPEG 500x500, ruta estable /images/og/<nombre>.jpg)
const ogHechas = new Set();
for (const p of catalogo) {
  const base = path.basename(p.imagenEstable, ".webp");
  p.ogImagen = `/images/og/${base}.jpg`;
  if (ogHechas.has(p.ogImagen)) continue; // dos productos pueden compartir foto
  ogHechas.add(p.ogImagen);
  const jpg = await sharp(path.join(DIST, p.imagenEstable)).flatten({ background: "#ffffff" }).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  escribir(path.join(DIST, p.ogImagen), jpg);
}

// ---------------------------------------------------------------- Íconos: sprite SVG con los íconos usados
const iconos = crearIconos(path.join(SRC, "iconos", "fontawesome-webfont.ttf"), path.join(SRC, "iconos", "font-awesome.min.css"));
const archivosJs = [...new Set([...JS_COMUNES, ...PAGINAS.flatMap((p) => p.scripts || []), ...CATALOGO.scripts, ...JS_BAJO_DEMANDA])];
const archivosConIconos = [
  ...fs.readdirSync(path.join(SRC, "pages")).map((f) => path.join(SRC, "pages", f)),
  ...fs.readdirSync(path.join(SRC, "partials")).map((f) => path.join(SRC, "partials", f)),
  ...archivosJs.map((f) => path.join(SRC, "js", f)),
  ...fs.readdirSync(path.join(SRC, "js", "comun")).map((f) => path.join(SRC, "js", "comun", f)),
  path.join(ROOT, "scripts", "lib", "contenido.mjs"),
];
const textosConIconos = archivosConIconos.map(leer);
// El build falla si un ícono no existe en Font Awesome 4.7 o no se puede convertir al sprite (se vería vacío)
iconos.exigirIconos(archivosConIconos.map((f, i) => ({ archivo: path.relative(ROOT, f), texto: textosConIconos[i] })));
const iconosUsados = iconos.usados(textosConIconos);
const spriteUrl = emitirAsset("img", "iconos", "svg", Buffer.from(iconos.sprite(iconosUsados)));

// ---------------------------------------------------------------- 2. JavaScript (minificado + hash)
const jsUrls = {};
const jsFuentes = {};
// Los íconos <i class="fa …"></i> de cualquier JS (también de los módulos importados) se convierten al sprite
const pluginIconos = {
  name: "iconos",
  setup(b) {
    b.onLoad({ filter: /\.m?js$/ }, (args) => ({ contents: iconos.transformar(leer(args.path), spriteUrl), loader: "js" }));
  },
};

async function emitirJs(nombre) {
  if (jsUrls[nombre]) return jsUrls[nombre];
  const archivo = path.join(SRC, "js", nombre);
  const src = iconos.transformar(leer(archivo), spriteUrl);
  let code;
  if (/^\s*import\s/m.test(src)) {
    // Script con módulos (p. ej. en-vivo.js): se empaqueta en un solo archivo
    const r = await esbuild.build({
      entryPoints: [archivo], bundle: true, write: false, format: "iife", minify: true,
      target: "es2018", charset: "utf8", plugins: [pluginIconos], logLevel: "silent",
    });
    code = r.outputFiles[0].text;
    jsFuentes[nombre] = code; // PurgeCSS revisa también las clases que usan los módulos
  } else {
    jsFuentes[nombre] = src;
    code = nombre.endsWith(".min.js") ? src : (await esbuild.transform(src, { minify: true, target: "es2018", charset: "utf8" })).code;
  }
  return (jsUrls[nombre] = emitirAsset("js", nombre.replace(/(\.min)?\.js$/, ""), "js", Buffer.from(code)));
}

// ---------------------------------------------------------------- 3. CSS (concatenado, url() reescritas)
function cargarCss(nombre) {
  const dir = path.join(SRC, "css");
  return leer(path.join(dir, nombre)).replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q, u) => {
    if (/^(data:|https?:|\/)/.test(u)) return m;
    const [limpio, sufijo = ""] = u.split(/(?=[?#])/);
    const archivo = path.resolve(dir, limpio);
    if (!fs.existsSync(archivo)) return m; // p. ej. .eot/.svg que el navegador nunca pide
    const ext = path.extname(archivo).slice(1);
    const url = emitirAsset(ext.match(/woff2?|ttf|otf/) ? "fonts" : "img", path.basename(archivo, "." + ext), ext, fs.readFileSync(archivo));
    assetsCss[path.basename(archivo)] = url;
    return `url("${url}${sufijo.replace(/\?[^#]*/, "")}")`;
  }) + "\n";
}
const assetsCss = {}; // nombre de archivo -> URL con hash (p. ej. para precargar fuentes)
const cssCrudo = CSS_FILES.map((f) => (f === "@iconos" ? iconos.css(iconosUsados) : cargarCss(f))).join("\n");
const CSS_PLACEHOLDER = "/__CSS_BUNDLE__";

// Scripts bajo demanda (no se cargan al abrir la página): su URL con hash va en un <meta>.
// emitirJs también los pasa a PurgeCSS, así se conservan las clases que usan.
varsGlobales.jsPedido = await emitirJs("pedido.js");
// Sus estilos van aparte (no bloquean la carga de las páginas); usan las variables de color del CSS del sitio
varsGlobales.cssPedido = emitirAsset("css", "pedido", "css",
  Buffer.from((await esbuild.transform(cargarCss("pedido.css"), { loader: "css", minify: true, charset: "utf8" })).code));

// Pendiente legal visible en cada build mientras el aviso de privacidad no se revise
if (leer(path.join(SRC, "pages", "aviso-de-privacidad.html")).includes("TODO-CONTADOR")) {
  console.warn("  TODO: revisar el aviso de privacidad con el contador (src/pages/aviso-de-privacidad.html, busca TODO-CONTADOR).");
}

// ---------------------------------------------------------------- 4. páginas
function dockVars(activo) {
  return { dock_inicio: activo === "inicio" ? " active" : "", dock_disenar: activo === "disenar" ? " active" : "", dock_catalogo: activo === "catalogo" ? " active" : "", dock_menu: activo === "menu" ? " active" : "" };
}

async function renderPagina(p, contenido) {
  const scripts = [];
  // Página privada (p. ej. /pedido/<token>): sin Analytics ni Vercel Insights (el token de la URL no sale del sitio),
  // noindex y sin enviar la URL como referer a otros sitios.
  const comunes = p.privada ? JS_COMUNES.filter((s) => s !== "analitica.js") : JS_COMUNES;
  for (const s of [...comunes, ...(p.scripts || [])]) scripts.push(`  <script defer src="${await emitirJs(s)}"></script>`);
  const vars = {
    title: p.title,
    description: p.description.replace("{telefono}", telefonoCorto(ajustes.whatsapp)),
    canonical: SITE.url + p.ruta,
    ogType: p.ogType || "website",
    ogImage: SITE.url + (p.ogImage?.path || SITE.ogImage.path),
    ogImageWidth: p.ogImage?.width || SITE.ogImage.width,
    ogImageHeight: p.ogImage?.height || SITE.ogImage.height,
    ogImageAlt: p.ogImage?.alt || SITE.ogImage.alt,
    twitterCard: p.twitterCard || "summary_large_image",
    // Fuente del H1 (Dancing Script) precargada; las @font-face están en el CSS (src/css/fuentes.css)
    fontsHead: FUENTES_PRECARGA.map((f) => `  <link rel="preload" href="${assetsCss[f]}" as="font" type="font/woff2" crossorigin />`).join("\n"),
    cssHead: `  <link rel="stylesheet" href="${CSS_PLACEHOLDER}" />`,
    scriptsHead: scripts.join("\n"),
    robots: p.privada ? `  <meta name="robots" content="noindex, nofollow" />\n  <meta name="referrer" content="no-referrer" />` : "",
    insights: p.privada ? "" : `  <!-- Vercel Web Analytics (script oficial servido por Vercel en el mismo dominio; la cola window.va está en analitica.js) -->\n  <script defer src="/_vercel/insights/script.js"></script>`,
    // Los parciales extra del <head> (p. ej. jsonld-bakery) usan variables de Ajustes ({{{openingHoursJson}}})
    headExtra: [...(p.headExtra || []).map((n) => "  " + render(parcial(n), varsGlobales)), p.jsonld || ""].join("\n"),
    ...dockVars(p.dock),
    ...varsGlobales,
    ...(p.vars || {}),
  };
  return iconos.transformar(render(
    `<!DOCTYPE html>
<html lang="es">

<head>
{{> head}}
</head>

<body>

  {{> topbar}}

  {{> header}}

  ${contenido}

  {{> footer}}

  {{> whatsapp-float}}

  {{> dock}}

  {{> drawer}}

</body>

</html>
`, vars), spriteUrl);
}

// Contenido pre-renderizado que se inserta en las páginas ({{{antojos}}}, {{{favoritos}}}…)
const estadoHoy = estadoRebanadas(antojos, datos.rebanadasAgotadasHoy ?? !!ajustes.ocultar_rebanadas_agotadas);
const hayRebanadas = estadoHoy === "hay";
const temporadas = temporadasInicio(datos.categorias, catalogo);
const contenidoGenerado = {
  antojos: renderAntojos(antojos, img),
  firmaRebanadas: firmaRebanadas(antojos),
  subtituloRebanadas: SUBTITULO_REBANADAS,
  claseSinRebanadas: hayRebanadas ? "" : " seccion-antojos--vacia",
  conRebanadasOculto: hayRebanadas ? "" : " hidden",
  sinRebanadas: hayRebanadas ? "" : htmlSinRebanadas(estadoHoy, waNumero),
  promos: htmlPromos(promosVigentes, (p) => img(p.foto, { alt: p.titulo, lazy: true, sizes: "(max-width: 767.98px) 100vw, 300px" })),
  firmaPromos: firmaPromos(promosVigentes),
  promosOculto: promosVigentes.length ? "" : " hidden",
  temporadas: renderTemporadas(temporadas, img),
  favoritos: renderFavoritos(catalogo, img, { excluir: new Set(temporadas.map((t) => t.cat.slug)) }),
};

const salidas = []; // { archivo, html, ruta }
for (const p of PAGINAS) {
  const contenido = fotosEstaticas(leer(path.join(SRC, "pages", `${p.archivo}.html`)).trim());
  salidas.push({ archivo: p.salida || `${p.archivo}.html`, ruta: p.ruta, privada: !!p.privada, html: await renderPagina({ ...p, vars: contenidoGenerado }, contenido) });
}

// Catálogo completo y una página por categoría, con la misma plantilla y los mismos scripts:
// /catalogo -> catalogo/index.html; /catalogo/<categoria> -> index.html dentro de la carpeta de sus productos
for (const categoria of [null, ...new Set(catalogo.map((p) => p.categoria))]) {
  const cfg = categoria ? textosPorCategoria[categoria] : CATALOGO;
  const { contenido, meta } = paginaListado(categoria, catalogo, img, SITE, cfg);
  salidas.push({ archivo: `${meta.ruta.slice(1)}/index.html`, ruta: meta.ruta, html: await renderPagina({ ...meta, dock: "catalogo", scripts: CATALOGO.scripts }, contenido) });
}

// Diseños que se pueden pedir desde /disenar?diseno=<categoria>/<slug> (nombre e imagen estable de 500 px).
// /disenar lo descarga solo al cargar un diseño; el servidor vuelve a validar el diseño al crear el pedido.
escribir(path.join(DIST, "datos", "disenos.json"), JSON.stringify(Object.fromEntries(catalogo
  .filter((p) => CATEGORIAS_PEDIR_DISENO.has(p.catSlug))
  .map((p) => [`${p.catSlug}/${p.slug}`, { n: p.nombre, f: p.imagenEstable }]))));

// Una página estática por producto: /catalogo/<categoria>/<slug>
for (const item of catalogo) {
  const { contenido, meta } = paginaProducto(item, catalogo, img, sitio);
  salidas.push({ archivo: `${item.url.slice(1)}.html`, ruta: item.url, html: await renderPagina({ ...meta, dock: "catalogo", scripts: ["visor.js", ...(item.presentaciones.length || item.sabores.length ? ["opciones-producto.js"] : [])] }, contenido) });
}

// Redirecciones registradas en Supabase (slug cambiado, producto borrado u oculto): página mínima con
// meta refresh inmediato + canonical al destino (Google la trata como redirección permanente).
// Son el respaldo: en Vercel, vercel.mjs convierte esas mismas redirecciones en 308/307 reales (van antes que los archivos).
const rutasPublicadas = new Set(salidas.map((s) => s.ruta));
let redireccionesEscritas = 0;
for (const r of datos.redirecciones) {
  if (rutasPublicadas.has(r.origen) || !/^\/[a-z0-9/-]+$/.test(r.origen)) continue;
  escribir(path.join(DIST, `${r.origen.slice(1)}.html`), paginaRedireccion(r.destino, SITE));
  redireccionesEscritas++;
}

// sitemap.xml con todas las URLs
const hoy = new Date().toISOString().slice(0, 10);
escribir(path.join(DIST, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${salidas.filter((s) => !s.privada).map((s) => `  <url><loc>${SITE.url}${s.ruta}</loc><lastmod>${hoy}</lastmod></url>`).join("\n")}
</urlset>
`);

// ---------------------------------------------------------------- 5. purgar, minificar y emitir CSS
const purgado = await new PurgeCSS().purge({
  content: [
    ...salidas.map((s) => ({ raw: s.html, extension: "html" })),
    ...Object.values(jsFuentes).map((raw) => ({ raw, extension: "js" })),
  ],
  css: [{ raw: cssCrudo }],
  fontFace: false,
  keyframes: false,
  variables: false,
  safelist: {
    // estados que se agregan por JS o por interacción
    standard: ["open", "show", "active", "activa", "has-items", "top-bar-hidden", "modal-open-scroll-lock", "d-none",
      "rebanada-agotada", "hot", "fade", "collapse", "collapsing", "disabled", "seccion-antojos--vacia"],
    greedy: [/^modal/, /^boutique-modal/, /^cajita/, /^bandeja/, /^antojo-toast/, /^franja-sin-rebanadas/],
  },
});
const cssMin = (await esbuild.transform(purgado[0].css, { loader: "css", minify: true, charset: "utf8" })).code;
const cssUrl = emitirAsset("css", "site", "css", Buffer.from(cssMin));

// ---------------------------------------------------------------- 6. HTML final
for (const s of salidas) {
  let html = s.html.replace(CSS_PLACEHOLDER, cssUrl);
  if (!RAPIDO) {
    html = await minificarHtml(html, {
      collapseWhitespace: true,
      conservativeCollapse: true, // nunca elimina por completo el espacio entre elementos en línea
      removeComments: true,
      collapseBooleanAttributes: true,
      minifyCSS: true,
      minifyJS: true,
      decodeEntities: false,
    });
  }
  escribir(path.join(DIST, s.archivo), html);
}

// ---------------------------------------------------------------- 7. Panel de administración (/admin)
const panel = await construirPanel({
  SRC, DIST, leer, escribir, emitirAsset, cargarCss, assetsCss, iconos, render, fuente,
  minificar: RAPIDO ? null : (html) => minificarHtml(html, { collapseWhitespace: true, conservativeCollapse: true, removeComments: true, decodeEntities: false }),
});

// ---------------------------------------------------------------- 8. Versión del despliegue
// El panel la lee antes y después de publicar: cuando cambia, el sitio nuevo ya está en línea.
// (Vercel la sirve con Cache-Control: no-store, ver vercel.mjs.)
escribir(path.join(DIST, "version.json"), JSON.stringify({
  version: crypto.randomUUID(),
  generadoEn: new Date().toISOString(),
  commit: (process.env.VERCEL_GIT_COMMIT_SHA || "").slice(0, 12) || null,
}));

borrarSobrantes();

const kb = (n) => (n / 1024).toFixed(1) + " KB";
console.log(`Build listo en ${Date.now() - t0} ms -> dist/`);
console.log(`  CSS: ${kb(Buffer.byteLength(cssCrudo))} -> purgado+minificado ${kb(Buffer.byteLength(cssMin))}`);
console.log(`  Páginas: ${salidas.length}`);
console.log(`  Panel /admin: JS ${kb(panel.jsBytes)}, CSS ${kb(panel.cssBytes)}`);
