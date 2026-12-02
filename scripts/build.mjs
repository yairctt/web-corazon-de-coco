// Build del sitio Corazón de Coco: genera dist/ listo para Vercel.
//   node scripts/build.mjs           -> build de producción
//   node scripts/build.mjs --rapido  -> igual pero sin minificar HTML (para desarrollo)
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import * as esbuild from "esbuild";
import { PurgeCSS } from "purgecss";
import { minify as minificarHtml } from "html-minifier-terser";
import sharp from "sharp";
import { SITE, CSS_FILES, JS_COMUNES, PAGINAS, FUENTES_PRECARGA, CATEGORIAS } from "./site.config.mjs";
import {
  renderAntojos, renderCatalogo, paginaProducto, paginaCategoria, paginaRedireccion,
  catalogoDesdeSupabase, rebanadasComoAntojos, textosCategoria, esc as escHtml,
} from "./lib/contenido.mjs";
import { crearIconos } from "./lib/iconos.mjs";
import { crearImagenes } from "./lib/imagenes.mjs";
import { fuenteDatos, leerContenido, urlFoto } from "./lib/datos.mjs";
import { lineasHorario } from "../src/js/comun/horario.mjs";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");
const SRC = path.join(ROOT, "src");
const RAPIDO = process.argv.includes("--rapido");
const t0 = Date.now();

// ---------------------------------------------------------------- utilidades
const leer = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const escribir = (p, data) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data); };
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
    else if (filtro(e.name, o)) { fs.mkdirSync(destino, { recursive: true }); fs.copyFileSync(o, d); }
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
// En Windows con OneDrive las carpetas de dist/ pueden quedar bloqueadas mientras se sincronizan: se borran
// los archivos uno por uno (con reintentos) y, si una carpeta sigue bloqueada, se deja vacía (no afecta al sitio).
function limpiarDist() {
  const bloqueado = (e) => ["EPERM", "EBUSY", "ENOTEMPTY"].includes(e.code);
  try {
    fs.rmSync(DIST, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 });
  } catch (e) {
    if (!bloqueado(e)) throw e;
    const vaciar = (dir) => {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          vaciar(p);
          try { fs.rmdirSync(p); } catch (err) { if (!bloqueado(err)) throw err; }
        } else {
          fs.rmSync(p, { force: true, maxRetries: 10, retryDelay: 200 });
        }
      }
    };
    vaciar(DIST);
  }
  fs.mkdirSync(DIST, { recursive: true });
}
limpiarDist();
copiarDir(path.join(ROOT, "public"), DIST);

// ---------------------------------------------------------------- Datos (Supabase)
// productos.json y data/antojos.json quedan en el repo solo como semilla de respaldo; el build ya no los lee.
const fuente = fuenteDatos();
const datos = await leerContenido(fuente);
const catalogo = catalogoDesdeSupabase(datos.categorias, datos.productos);
const antojos = rebanadasComoAntojos(datos.rebanadas);
const ajustes = datos.ajustes;
const textosPorCategoria = Object.fromEntries(datos.categorias.map((c) => [c.nombre, textosCategoria(c, CATEGORIAS[c.nombre])]));
console.log(`Contenido desde Supabase (${fuente.nombre}): ${catalogo.length} productos, ${antojos.length} rebanadas, ${datos.redirecciones.length} redirecciones`);

// Valores de ajustes que se pre-renderizan en todas las páginas (el sitio los actualiza en vivo)
const varsGlobales = {
  avisoTopbar: ajustes.aviso_topbar,
  horarioHtml: lineasHorario(ajustes.horario).map(escHtml).join("<br>"),
};

// ---------------------------------------------------------------- Fotos: AVIF + WebP 400w/800w con hash
const imagenes = crearImagenes({
  root: ROOT, dist: DIST, emitirAsset,
  cacheDir: path.join(ROOT, "node_modules", ".cache", "cdc-imagenes"),
  urlRemota: (ruta) => urlFoto(fuente, ruta),
});
const fotosEnPaginas = fs.readdirSync(path.join(SRC, "pages"))
  .flatMap((f) => [...leer(path.join(SRC, "pages", f)).matchAll(/<img src="\/?(images\/[^"]+\.webp)"/g)].map((m) => m[1]));
await imagenes.procesarTodas([...antojos.map((a) => a.imagen), ...catalogo.map((p) => p.imagen), ...fotosEnPaginas]);
// Ruta estable /images/<nombre>.webp de cada foto (la usan la bandeja, el modal y las imágenes para redes)
for (const x of [...catalogo, ...antojos]) x.imagenEstable = imagenes.info.get(x.imagen).estable;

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
for (const p of catalogo) {
  const base = path.basename(p.imagenEstable, ".webp");
  p.ogImagen = `/images/og/${base}.jpg`;
  const destino = path.join(DIST, p.ogImagen);
  if (fs.existsSync(destino)) continue; // dos productos pueden compartir foto
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  await sharp(path.join(DIST, p.imagenEstable)).flatten({ background: "#ffffff" }).jpeg({ quality: 82, mozjpeg: true }).toFile(destino);
}

// ---------------------------------------------------------------- Íconos: sprite SVG con los íconos usados
const iconos = crearIconos(path.join(SRC, "iconos", "fontawesome-webfont.ttf"), path.join(SRC, "iconos", "font-awesome.min.css"));
const archivosJs = [...new Set([...JS_COMUNES, ...PAGINAS.flatMap((p) => p.scripts || [])])];
const textosConIconos = [
  ...fs.readdirSync(path.join(SRC, "pages")).map((f) => leer(path.join(SRC, "pages", f))),
  ...fs.readdirSync(path.join(SRC, "partials")).map((f) => leer(path.join(SRC, "partials", f))),
  ...archivosJs.map((f) => leer(path.join(SRC, "js", f))),
  leer(path.join(ROOT, "scripts", "lib", "contenido.mjs")),
];
const iconosUsados = iconos.usados(textosConIconos);
const spriteUrl = emitirAsset("img", "iconos", "svg", Buffer.from(iconos.sprite(iconosUsados)));

// ---------------------------------------------------------------- 2. JavaScript (minificado + hash)
const jsUrls = {};
const jsFuentes = {};
async function emitirJs(nombre) {
  if (jsUrls[nombre]) return jsUrls[nombre];
  const src = iconos.transformar(leer(path.join(SRC, "js", nombre)), spriteUrl);
  jsFuentes[nombre] = src;
  const code = nombre.endsWith(".min.js") ? src : (await esbuild.transform(src, { minify: true, target: "es2018", charset: "utf8" })).code;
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

// ---------------------------------------------------------------- 4. páginas
function dockVars(activo) {
  return { dock_inicio: activo === "inicio" ? " active" : "", dock_disenar: activo === "disenar" ? " active" : "", dock_catalogo: activo === "catalogo" ? " active" : "", dock_menu: activo === "menu" ? " active" : "" };
}

async function renderPagina(p, contenido) {
  const scripts = [];
  for (const s of [...JS_COMUNES, ...(p.scripts || [])]) scripts.push(`  <script defer src="${await emitirJs(s)}"></script>`);
  const vars = {
    title: p.title,
    description: p.description,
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
    headExtra: [...(p.headExtra || []).map((n) => "  " + parcial(n)), p.jsonld || ""].join("\n"),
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

// Contenido pre-renderizado que se inserta en las páginas ({{{antojos}}}, {{{catalogo}}})
const contenidoGenerado = { antojos: renderAntojos(antojos, img), catalogo: renderCatalogo(catalogo, img) };

const salidas = []; // { archivo, html, ruta }
for (const p of PAGINAS) {
  const contenido = fotosEstaticas(leer(path.join(SRC, "pages", `${p.archivo}.html`)).trim());
  salidas.push({ archivo: p.salida || `${p.archivo}.html`, ruta: p.ruta, html: await renderPagina({ ...p, vars: contenidoGenerado }, contenido) });
}

// Una página por categoría: /catalogo/<categoria> (index.html dentro de la carpeta de sus productos)
for (const categoria of new Set(catalogo.map((p) => p.categoria))) {
  const cfg = textosPorCategoria[categoria];
  const { contenido, meta } = paginaCategoria(categoria, catalogo, img, SITE, cfg);
  salidas.push({ archivo: `${meta.ruta.slice(1)}/index.html`, ruta: meta.ruta, html: await renderPagina({ ...meta, dock: "catalogo" }, contenido) });
}

// Una página estática por producto: /catalogo/<categoria>/<slug>
for (const item of catalogo) {
  const { contenido, meta } = paginaProducto(item, catalogo, img, SITE);
  salidas.push({ archivo: `${item.url.slice(1)}.html`, ruta: item.url, html: await renderPagina({ ...meta, dock: "catalogo" }, contenido) });
}

// Redirecciones registradas en Supabase (slug cambiado, producto borrado u oculto): página mínima con
// meta refresh inmediato + canonical al destino (Google la trata como redirección permanente).
// Las redirecciones fijas del sitio (/product, /about, /contact) siguen siendo 308 en vercel.json.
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
${salidas.map((s) => `  <url><loc>${SITE.url}${s.ruta}</loc><lastmod>${hoy}</lastmod></url>`).join("\n")}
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
      "rebanada-agotada", "hot", "fade", "collapse", "collapsing", "disabled"],
    greedy: [/^modal/, /^boutique-modal/, /^cajita/, /^bandeja/, /^antojo-toast/],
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

const kb = (n) => (n / 1024).toFixed(1) + " KB";
console.log(`Build listo en ${Date.now() - t0} ms -> dist/`);
console.log(`  CSS: ${kb(Buffer.byteLength(cssCrudo))} -> purgado+minificado ${kb(Buffer.byteLength(cssMin))}`);
console.log(`  Páginas: ${salidas.length}`);
