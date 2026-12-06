// Fotos de productos: genera AVIF + WebP en varios anchos (con hash) y el HTML <picture> correspondiente.
//
// Fuente: images/fuentes/<nombre>.(png|jpg|jpeg|webp). En los datos se sigue referenciando
// "images/<nombre>.webp", que además se publica tal cual (ruta estable para la bandeja y enlaces viejos).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import sharp from "sharp";

const ANCHOS = [400, 800]; // se recortan al ancho de la foto original si es menor
// Visor de fotos (zoom): WebP de hasta 1600 px, solo si la original es más ancha que la mayor de ANCHOS
// (nunca se amplía artificialmente: si no, el visor usa la mayor que ya existe).
const ANCHO_GRANDE = 1600;
const CALIDAD = { avif: { quality: 50, effort: 4 }, webp: { quality: 80 } };
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * @param urlRemota  función (ruta) -> URL pública en Supabase Storage, para rutas que no empiezan con "images/"
 */
export function crearImagenes({ root, dist, emitirAsset, escribir, cacheDir, urlRemota }) {
  const info = new Map(); // ruta -> { ancho, alto, avif: [{w,url}], webp: [{w,url}], estable }
  const establesEscritas = new Set();
  const basesUsadas = new Map(); // nombre estable -> ruta que lo usa (evita choques entre fotos distintas)
  fs.mkdirSync(path.join(cacheDir, "remotas"), { recursive: true });

  /**
   * Devuelve { buf, base } de una foto:
   *  - "images/<nombre>.webp" -> original local en images/fuentes/<nombre>.(png|jpg|jpeg|webp) (fotos de diseño de las páginas)
   *  - "<carpeta>/<nombre>-<hash>.webp" -> archivo del bucket "fotos" de Supabase (se descarga una vez y queda en caché)
   */
  async function fuenteDe(ruta) {
    const nombre = path.basename(ruta).replace(/\.[a-z0-9]+$/i, "");
    if (ruta.startsWith("images/")) {
      for (const ext of ["png", "jpg", "jpeg", "webp"]) {
        const f = path.join(root, "images", "fuentes", `${nombre}.${ext}`);
        if (fs.existsSync(f)) return { buf: fs.readFileSync(f), base: nombre };
      }
      throw new Error(`No hay foto fuente para ${ruta} en images/fuentes/`);
    }
    if (!urlRemota) throw new Error(`No se puede descargar ${ruta}: falta la URL de Supabase`);
    // Las rutas del bucket llevan el hash del contenido, así que nunca cambian: caché por ruta
    const cache = path.join(cacheDir, "remotas", crypto.createHash("sha256").update(ruta).digest("hex").slice(0, 24) + ".webp");
    let buf;
    if (fs.existsSync(cache)) buf = fs.readFileSync(cache);
    else {
      let res;
      for (let intento = 1; intento <= 3; intento++) {
        res = await fetch(urlRemota(ruta), { signal: AbortSignal.timeout(20000) }).catch((e) => ({ ok: false, status: e.message }));
        if (res.ok) break;
        await new Promise((r) => setTimeout(r, intento * 1500));
      }
      if (!res.ok) throw new Error(`No se pudo descargar la foto ${ruta} de Supabase (${res.status})`);
      buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(cache, buf);
    }
    // nombre legible sin el hash final: "migradas/brownie-1a2b3c4d5e.webp" -> "brownie"
    return { buf, base: nombre.replace(/-[0-9a-f]{8,}$/i, "") };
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
    let { buf: srcBuf, base } = await fuenteDe(clave);
    // Las fotos de diseño locales (images/…) solo se muestran con <picture>: no necesitan ruta estable.
    const local = clave.startsWith("images/");
    // Dos fotos distintas del bucket con el mismo nombre legible: la segunda lleva un sufijo para no pisar /images/<nombre>.webp
    if (!local) {
      if (basesUsadas.has(base) && basesUsadas.get(base) !== clave) {
        base = `${base}-${crypto.createHash("sha256").update(clave).digest("hex").slice(0, 6)}`;
      }
      basesUsadas.set(base, clave);
    }
    const meta = await sharp(srcBuf).metadata();
    const anchos = [...new Set(ANCHOS.map((w) => Math.min(w, meta.width)))];
    const datos = { ancho: meta.width, alto: meta.height, avif: [], webp: [] };
    for (const w of anchos) {
      for (const formato of ["avif", "webp"]) {
        datos[formato].push({ w, url: emitirAsset("img", `${base}-${w}`, formato, await codificar(srcBuf, w, formato)) });
      }
    }
    // Foto para el visor (zoom): { url, w, h }
    if (meta.width > Math.max(...anchos)) {
      const w = Math.min(ANCHO_GRANDE, meta.width);
      datos.grande = { url: emitirAsset("img", `${base}-${w}`, "webp", await codificar(srcBuf, w, "webp")), w, h: Math.round((meta.height * w) / meta.width) };
    } else {
      const mayor = datos.webp[datos.webp.length - 1];
      datos.grande = { url: mayor.url, w: mayor.w, h: Math.round((meta.height * mayor.w) / meta.width) };
    }
    // Ruta estable /images/<nombre>.webp (500 px) de las fotos del bucket: bandeja, modal e imagen para redes
    if (!local) {
      const estable = path.join(dist, "images", `${base}.webp`);
      if (!establesEscritas.has(estable)) {
        establesEscritas.add(estable);
        escribir(estable, await codificar(srcBuf, Math.min(500, meta.width), "webp"));
      }
      datos.estable = `/images/${base}.webp`;
    }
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
