// Servidor estático local que imita a Vercel (cleanUrls + gzip). Sirve dist/.
//   node scripts/serve.mjs [carpeta] [puerto]
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const TIPOS = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".avif": "image/avif", ".png": "image/png",
  ".jpg": "image/jpeg", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml",
};

export function servir(raiz, puerto) {
  raiz = path.resolve(raiz);
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split("?")[0]);
    if (p.startsWith("/_vercel/") || p.startsWith("/api/")) { res.writeHead(204); return res.end(); } // sin funciones en local
    if (p.endsWith("/")) p += "index.html";
    let f = path.join(raiz, p);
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
