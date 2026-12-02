// Fotos de productos: genera AVIF + WebP en varios anchos (con hash) y el HTML <picture> correspondiente.
//
// Fuente: images/fuentes/<nombre>.(png|jpg|jpeg|webp). En los datos se sigue referenciando
// "images/<nombre>.webp", que además se publica tal cual (ruta estable para la bandeja y enlaces viejos).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import sharp from "sharp";

const ANCHOS = [400, 800]; // se recortan al ancho de la foto original si es menor
const CALIDAD = { avif: { quality: 50, effort: 4 }, webp: { quality: 80 } };
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function crearImagenes({ root, dist, emitirAsset, cacheDir }) {
  const info = new Map(); // "images/x.webp" -> { ancho, alto, avif: [{w,url}], webp: [{w,url}], estable }
  fs.mkdirSync(cacheDir, { recursive: true });

  function fuenteDe(ruta) {
    const base = path.basename(ruta).replace(/\.[a-z0-9]+$/i, "");
    for (const ext of ["png", "jpg", "jpeg", "webp"]) {
      const f = path.join(root, "images", "fuentes", `${base}.${ext}`);
      if (fs.existsSync(f)) return { f, base };
    }
    throw new Error(`No hay foto fuente para ${ruta} en images/fuentes/`);
  }

  // Codifica con caché en disco (las fotos no cambian entre builds)
  async function codificar(srcBuf, w, formato) {
    const clave = crypto.createHash("sha256").update(srcBuf).update(`${w}|${formato}|${JSON.stringify(CALIDAD[formato])}`).digest("hex").slice(0, 24);
    const cache = path.join(cacheDir, `${clave}.${formato}`);
    if (fs.existsSync(cache)) return fs.readFileSync(cache);
    const buf = await sharp(srcBuf).resize({ width: w, withoutEnlargement: true })[formato](CALIDAD[formato]).toBuffer();
    fs.writeFileSync(cache, buf);
    return buf;
  }

  async function procesar(ruta) {
    const clave = ruta.replace(/^\//, "");
    if (info.has(clave)) return info.get(clave);
    const { f, base } = fuenteDe(clave);
    const srcBuf = fs.readFileSync(f);
    const meta = await sharp(srcBuf).metadata();
    const anchos = [...new Set(ANCHOS.map((w) => Math.min(w, meta.width)))];
    const datos = { ancho: meta.width, alto: meta.height, avif: [], webp: [] };
    for (const w of anchos) {
      for (const formato of ["avif", "webp"]) {
        datos[formato].push({ w, url: emitirAsset("img", `${base}-${w}`, formato, await codificar(srcBuf, w, formato)) });
      }
    }
    // Ruta estable /images/<nombre>.webp (500 px, igual que antes)
    const estable = path.join(dist, "images", `${base}.webp`);
    if (!fs.existsSync(estable)) {
      fs.mkdirSync(path.dirname(estable), { recursive: true });
      fs.writeFileSync(estable, await codificar(srcBuf, Math.min(500, meta.width), "webp"));
    }
    datos.estable = `/images/${base}.webp`;
    info.set(clave, datos);
    return datos;
  }

  /** Procesa varias fotos en paralelo (lotes de 6). */
  async function procesarTodas(rutas) {
    const unicas = [...new Set(rutas.map((r) => r.replace(/^\//, "")))];
    for (let i = 0; i < unicas.length; i += 6) await Promise.all(unicas.slice(i, i + 6).map(procesar));
  }

  /**
   * HTML <picture> (AVIF + WebP) para una foto ya procesada.
   * opciones: alt, sizes, lazy (true), prioridad (fetchpriority="high"), extra (atributos crudos para <img>)
   */
  function picture(ruta, { alt = "", sizes = "100vw", lazy = true, prioridad = false, extra = "" } = {}) {
    const d = info.get(ruta.replace(/^\//, ""));
    if (!d) throw new Error(`Foto no procesada: ${ruta}`);
    const srcset = (lista) => lista.map((v) => `${v.url} ${v.w}w`).join(", ");
    const menor = d.webp[0].url;
    const attrs = [
      `src="${menor}"`, `srcset="${srcset(d.webp)}"`, `sizes="${sizes}"`, `alt="${esc(alt)}"`,
      `width="${d.ancho}"`, `height="${d.alto}"`,
      lazy ? `loading="lazy"` : "", `decoding="async"`, prioridad ? `fetchpriority="high"` : "", extra,
    ].filter(Boolean).join(" ");
    return `<picture class="foto"><source type="image/avif" srcset="${srcset(d.avif)}" sizes="${sizes}"><source type="image/webp" srcset="${srcset(d.webp)}" sizes="${sizes}"><img ${attrs}></picture>`;
  }

  return { procesarTodas, picture, info };
}
