// Verifica que ningún enlace interno del build dé 404 ni pase por una redirección.
//   node scripts/check-links.mjs        (lo ejecuta también `npm run build`)
//
// 1) Revisión estática con las reglas de Vercel: redirecciones fijas de vercel.mjs, cleanUrls (.html e /index
//    redirigen), barras finales, archivos inexistentes y anclas (#id) que no existen en la página destino.
// 2) Petición HTTP real de cada URL interna al servidor local (scripts/serve.mjs), sin seguir redirecciones:
//    todas deben responder 200.
//
// Revisa href, src, srcset, data-imagen, canonical, og:url/og:image, JSON-LD, sitemap.xml y las rutas
// escritas en los JS de /assets/js.
import fs from "node:fs";
import path from "node:path";
import { servir } from "./serve.mjs";
import { configVercel } from "./lib/vercel-config.mjs";

const DIST = path.resolve("dist");
const SITIO = "https://www.corazondcoco.com";
const vercel = await configVercel();
const redirecciones = (vercel.redirects || []).filter((r) => !r.has);

// --------------------------------------------------------------------------- utilidades
function listar(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? listar(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}
const rel = (f) => "/" + path.relative(DIST, f).split(path.sep).join("/");
/** URL pública de un HTML del build (cleanUrls). */
const urlDeHtml = (f) => rel(f).replace(/\/index\.html$/, "").replace(/\.html$/, "") || "/";

function coincideRedireccion(ruta) {
  for (const r of redirecciones) {
    const re = new RegExp("^" + r.source.replace(/:[a-z]+\*/gi, ".*").replace(/:[a-z]+/gi, "[^/]+") + "$", "i");
    if (re.test(ruta)) return r;
  }
  return null;
}

/** Archivo de dist que sirve una ruta (o null). */
function resolver(ruta) {
  const f = path.join(DIST, decodeURIComponent(ruta));
  if (ruta === "/") return path.join(DIST, "index.html");
  if (fs.existsSync(f) && fs.statSync(f).isFile()) return f;
  if (fs.existsSync(f + ".html")) return f + ".html";
  if (fs.existsSync(path.join(f, "index.html"))) return path.join(f, "index.html");
  return null;
}

const idsCache = new Map();
const ids = (archivo) => {
  if (!idsCache.has(archivo)) idsCache.set(archivo, new Set([...fs.readFileSync(archivo, "utf8").matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])));
  return idsCache.get(archivo);
};

// --------------------------------------------------------------------------- recolectar enlaces
const archivos = listar(DIST);
const enlaces = []; // { desde, valor }
const agregar = (desde, valor) => { if (valor) enlaces.push({ desde, valor: valor.trim() }); };

for (const f of archivos.filter((x) => x.endsWith(".html"))) {
  const html = fs.readFileSync(f, "utf8");
  const desde = urlDeHtml(f);
  for (const m of html.matchAll(/\s(?:href|src|data-imagen)="([^"]*)"/g)) agregar(desde, m[1]);
  for (const m of html.matchAll(/\ssrcset="([^"]*)"/g)) m[1].split(",").forEach((c) => agregar(desde, c.trim().split(/\s+/)[0]));
  for (const m of html.matchAll(/<meta[^>]+content="(https:\/\/www\.corazondcoco\.com[^"]*)"/g)) agregar(desde, m[1]);
  // JSON-LD: todas las URLs del sitio salvo "@id" (identificadores de nodo, no enlaces)
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    const recorrer = (v, clave) => {
      if (typeof v === "string") { if (clave !== "@id" && v.startsWith(SITIO)) agregar(desde, v); }
      else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) recorrer(x, k);
    };
    recorrer(JSON.parse(m[1]));
  }
}
for (const m of fs.readFileSync(path.join(DIST, "sitemap.xml"), "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)) agregar("/sitemap.xml", m[1]);
// Rutas escritas en los JS del sitio (p. ej. "/#antojos"); se ignoran prefijos terminados en "/" (reemplazos de texto).
// El JS del panel (/admin) no se revisa: incluye librerías con rutas de API que no son páginas del sitio.
for (const f of archivos.filter((x) => /\/assets\/js\/(?!panel\.).*\.js$/.test(x.split(path.sep).join("/")))) {
  for (const m of fs.readFileSync(f, "utf8").matchAll(/["'`](\/(?:[a-z0-9_-]+\/?)*(?:#[a-z0-9_-]+)?)["'`]/gi)) {
    // /api/… son funciones de Vercel, no páginas
    if ((m[1] === "/" || !m[1].endsWith("/")) && !m[1].startsWith("/api/")) agregar(rel(f), m[1]);
  }
}

// --------------------------------------------------------------------------- revisión estática
const errores = [];
const internas = new Set();
for (const { desde, valor } of enlaces) {
  let v = valor;
  if (v.startsWith(SITIO)) v = v.slice(SITIO.length) || "/";
  if (/^(https?:|mailto:|tel:|javascript:|data:)/i.test(v) || v.startsWith("//")) continue;
  if (v.startsWith("/_vercel/")) continue; // lo sirve Vercel en producción (Web Analytics)
  if (v === "" || v === "#") { errores.push(`${desde}: enlace vacío "${valor}"`); continue; }

  const base = "http://x" + desde;
  const u = new URL(v, base);
  const ruta = decodeURI(u.pathname);
  const destino = `${desde} -> ${valor}`;

  const r = coincideRedireccion(ruta);
  if (r) { errores.push(`REDIRECCIÓN ${destino} (vercel.mjs: ${r.source} -> ${r.destination})`); continue; }
  if (/\.html$/.test(ruta) || /\/index$/.test(ruta)) { errores.push(`REDIRECCIÓN ${destino} (cleanUrls quita .html / index)`); continue; }
  if (ruta.length > 1 && ruta.endsWith("/")) { errores.push(`BARRA FINAL ${destino} (usar ${ruta.slice(0, -1)})`); continue; }

  const archivo = resolver(ruta);
  if (!archivo) { errores.push(`404 ${destino}`); continue; }
  if (u.hash && archivo.endsWith(".html") && !ids(archivo).has(decodeURIComponent(u.hash.slice(1)))) {
    errores.push(`ANCLA ${destino} (no existe id="${u.hash.slice(1)}" en ${ruta})`);
  }
  internas.add(ruta);
}

// --------------------------------------------------------------------------- revisión HTTP
const server = await servir(DIST, 4790);
const puerto = server.puerto;
const lista = [...internas];
for (let i = 0; i < lista.length; i += 20) {
  await Promise.all(lista.slice(i, i + 20).map(async (ruta) => {
    const res = await fetch(`http://localhost:${puerto}${encodeURI(ruta)}`, { redirect: "manual" });
    if (res.status !== 200) errores.push(`HTTP ${res.status} ${ruta}${res.headers.get("location") ? " -> " + res.headers.get("location") : ""}`);
  }));
}
server.close();

const paginas = archivos.filter((x) => x.endsWith(".html")).length;
console.log(`Enlaces: ${enlaces.length} revisados en ${paginas} páginas + sitemap + JS; ${internas.size} URLs internas únicas pedidas por HTTP.`);
if (errores.length) {
  const unicos = [...new Set(errores)];
  console.error(`\n${unicos.length} problema(s):\n` + unicos.slice(0, 40).map((e) => "  - " + e).join("\n") + (unicos.length > 40 ? `\n  … y ${unicos.length - 40} más` : ""));
  process.exit(1);
}
console.log("OK: ningún enlace interno da 404 ni pasa por una redirección.");
