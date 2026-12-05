// Servidor estático local que imita a Vercel (cleanUrls + gzip). Sirve dist/.
//   node scripts/serve.mjs [carpeta] [puerto]
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { configVercel } from "./lib/vercel-config.mjs";
import { leerEnv } from "./lib/entorno.mjs";

const requerir = createRequire(import.meta.url);

/** Variables para correr las funciones /api en local: SIEMPRE el proyecto dev de Supabase. */
export function entornoApiDev() {
  const e = leerEnv();
  return {
    SUPABASE_URL: e.SUPABASE_DEV_URL, SUPABASE_PUBLISHABLE_KEY: e.SUPABASE_DEV_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY: e.SUPABASE_DEV_SECRET_KEY,
    TURNSTILE_SECRET_KEY: e.TURNSTILE_SECRET_KEY, HASH_SALT: e.HASH_SALT,
  };
}

/** Ejecuta api/<nombre>.js como lo haría Vercel (req.body ya convertido de JSON; res.status().json()). */
function ejecutarApi(nombre, req, res) {
  const archivo = path.resolve("api", `${nombre}.js`);
  if (!/^[a-z-]+$/.test(nombre) || !fs.existsSync(archivo)) { res.writeHead(404); return res.end(); }
  let datos = "";
  req.on("data", (d) => { datos += d; if (datos.length > 64 * 1024) req.destroy(); });
  req.on("end", async () => {
    let body = datos;
    if (/application\/json/.test(req.headers["content-type"] || "")) { try { body = JSON.parse(datos); } catch { body = undefined; } }
    const cabeceras = {};
    const r = {
      setHeader: (k, v) => { cabeceras[k] = v; },
      status(c) { res.statusCode = c; return r; },
      json(c) { res.writeHead(res.statusCode || 200, { ...cabeceras, "Content-Type": "application/json; charset=utf-8" }); res.end(JSON.stringify(c)); return r; },
      end(c) { res.writeHead(res.statusCode || 200, cabeceras); res.end(c); return r; },
    };
    try {
      await requerir(archivo)({ method: req.method, headers: req.headers, body, socket: req.socket, query: {} }, r);
    } catch (e) {
      console.error(`api/${nombre}:`, e.message);
      if (!res.headersSent) { res.writeHead(500); res.end(); }
    }
  });
}

const TIPOS = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".avif": "image/avif", ".png": "image/png",
  ".jpg": "image/jpeg", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml",
};

// Redirecciones simples de vercel.mjs (sin parámetros ni condiciones de host), para probar en local
// Reescrituras de vercel.mjs con un parámetro al final (p. ej. /pedido/:token -> /pedido), para probar en local
async function cargarReescrituras() {
  try {
    const v = await configVercel();
    return (v.rewrites || []).filter((r) => /^\/[a-z0-9/-]+\/:[a-z]+$/.test(r.source))
      .map((r) => ({ prefijo: r.source.replace(/:[a-z]+$/, ""), destino: r.destination }));
  } catch { return []; }
}

async function cargarRedirecciones() {
  try {
    const v = await configVercel();
    return new Map((v.redirects || []).filter((r) => !r.has && !r.source.includes(":")).map((r) => [r.source, r]));
  } catch { return new Map(); }
}

/** opciones.api = true: ejecuta las funciones de /api (con process.env; ver entornoApiDev). */
export async function servir(raiz, puerto, opciones = {}) {
  raiz = path.resolve(raiz);
  const redirecciones = await cargarRedirecciones();
  const reescrituras = await cargarReescrituras();
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split("?")[0]);
    if (p.startsWith("/api/") && opciones.api) return ejecutarApi(p.slice(5), req, res);
    if (p.startsWith("/_vercel/") || p.startsWith("/api/")) { res.writeHead(204); return res.end(); } // sin funciones en local
    const r = redirecciones.get(p);
    if (r) { res.writeHead(r.permanent === false ? 307 : 308, { Location: r.destination }); return res.end(); }
    const rw = reescrituras.find((x) => p.startsWith(x.prefijo) && /^[^/]+$/.test(p.slice(x.prefijo.length)));
    if (rw) p = rw.destino;
    if (p.endsWith("/")) p += "index.html";
    let f = path.join(raiz, p);
    if (fs.existsSync(f) && fs.statSync(f).isDirectory() && fs.existsSync(path.join(f, "index.html"))) f = path.join(f, "index.html"); // /catalogo -> catalogo/index.html
    if (!fs.existsSync(f) && fs.existsSync(f + ".html")) f += ".html"; // cleanUrls
    if (!f.startsWith(raiz) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("404 - no encontrado");
    }
    const headers = { "Content-Type": TIPOS[path.extname(f)] || "application/octet-stream", "Cache-Control": "no-cache" };
    let body = fs.readFileSync(f);
    if (/\.(html|css|js|json|svg|txt|xml)$/.test(f) && /gzip/.test(req.headers["accept-encoding"] || "")) {
      body = zlib.gzipSync(body);
      headers["Content-Encoding"] = "gzip";
    }
    res.writeHead(200, headers);
    res.end(body);
  });
  // Si el puerto está ocupado, prueba los siguientes (hasta 10)
  return new Promise((resolve, reject) => {
    let intentos = 0;
    server.on("error", (e) => {
      if (e.code === "EADDRINUSE" && intentos++ < 10) { puerto++; server.listen(puerto); }
      else reject(e);
    });
    server.on("listening", () => { server.puerto = puerto; resolve(server); });
    server.listen(puerto);
  });
}

// Uso directo: node scripts/serve.mjs dist 4173
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [carpeta = "dist", puerto = "4173"] = process.argv.slice(2);
  const server = await servir(carpeta, Number(puerto));
  console.log(`Sirviendo ${carpeta}/ en http://localhost:${server.puerto}`);
}
