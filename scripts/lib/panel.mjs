// Build del panel de administración (/admin): bundle propio, CSS propio y CSP propia.
// El sitio público no carga nada del panel, y el panel no carga Analytics.
import fs from "node:fs";
import path from "node:path";
import * as esbuild from "esbuild";
import sharp from "sharp";
import { leerEnv } from "./entorno.mjs";

const listar = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? listar(path.join(dir, e.name)) : [path.join(dir, e.name)]));

/**
 * Genera dist/admin/index.html y dist/admin/nueva-contrasena.html (la misma app; el enlace del correo
 * de recuperar contraseña llega a la segunda).
 */
export async function construirPanel({ SRC, DIST, leer, escribir, emitirAsset, cargarCss, assetsCss, iconos, render, fuente, minificar }) {
  const dirPanel = path.join(SRC, "admin");
  const fuentesJs = [...listar(dirPanel), ...listar(path.join(SRC, "js", "comun"))].filter((f) => /\.m?js$/.test(f));

  // Íconos: el build falla si alguno no existe o no se puede convertir al sprite (se vería vacío)
  iconos.exigirIconos([...fuentesJs, path.join(dirPanel, "panel.html")].map((f) => ({ archivo: path.relative(path.dirname(SRC), f), texto: leer(f) })));
  // Íconos: sprite propio con los que usa el panel (el del sitio no cambia)
  const usados = iconos.usados(fuentesJs.map(leer));
  const spriteUrl = emitirAsset("img", "iconos-panel", "svg", Buffer.from(iconos.sprite(usados)));

  // JavaScript: app + supabase-js + SortableJS en un solo archivo
  const r = await esbuild.build({
    entryPoints: [path.join(dirPanel, "app.js")], bundle: true, write: false, format: "iife", minify: true,
    target: ["es2020", "safari15"], charset: "utf8", logLevel: "silent", legalComments: "none",
    plugins: [{
      name: "iconos-panel",
      setup(b) {
        b.onLoad({ filter: /[\\/]src[\\/].*\.m?js$/ }, (a) => ({ contents: iconos.transformar(leer(a.path), spriteUrl), loader: "js" }));
      },
    }],
  });
  const jsUrl = emitirAsset("js", "panel", "js", Buffer.from(r.outputFiles[0].text));

  // CSS: fuentes del sitio + variables y estilos de promociones del sitio (vista previa) + estilos del panel
  const sitio = leer(path.join(SRC, "css", "reposteria-luxury.css"));
  const variables = (sitio.match(/:root\s*\{[^}]*\}/) || [""])[0];
  const ini = sitio.indexOf("PROMOCIONES ("), fin = sitio.indexOf("CALENDARIO DEL COTIZADOR");
  if (ini < 0 || fin < 0) throw new Error("No se encontró la sección de promociones en reposteria-luxury.css (vista previa del panel)");
  const promos = sitio.slice(sitio.lastIndexOf("/*", ini), sitio.lastIndexOf("/*", fin));
  const css = [cargarCss("fuentes.css"), variables, promos, leer(path.join(dirPanel, "panel.css"))].join("\n");
  const cssMin = (await esbuild.transform(css, { loader: "css", minify: true, charset: "utf8" })).code;
  const cssUrl = emitirAsset("css", "panel", "css", Buffer.from(cssMin));

  const hostSupabase = new URL(fuente.url).origin;
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${hostSupabase}`,
    "font-src 'self' data:",
    `connect-src 'self' ${hostSupabase}`,
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "manifest-src 'self'",
  ].join("; ");

  // App instalable (PWA): íconos con el corazón de la marca, manifiesto y service worker (avisos push)
  await escribirApp({ SRC, DIST, escribir, iconos });
  // Clave pública VAPID para suscribirse a los avisos (en Vercel, la del entorno; en local, la de .env)
  const vapid = process.env.VAPID_PUBLIC_KEY || leerEnv().VAPID_PUBLIC_KEY || "";

  let html = render(leer(path.join(dirPanel, "panel.html")), {
    csp, supabaseUrl: fuente.url, supabaseClave: fuente.clave, jsUrl, cssUrl, vapid,
    fontsHead: `  <link rel="preload" href="${assetsCss["outfit-latin.woff2"]}" as="font" type="font/woff2" crossorigin />`,
  });
  html = iconos.transformar(html, spriteUrl);
  if (minificar) html = await minificar(html);
  escribir(path.join(DIST, "admin", "index.html"), html);
  escribir(path.join(DIST, "admin", "nueva-contrasena.html"), html);
  return { jsBytes: r.outputFiles[0].text.length, cssBytes: cssMin.length };
}

/** Íconos (180/192/512 y "maskable"), manifiesto y service worker del panel. Rutas fijas dentro de /admin/. */
async function escribirApp({ SRC, DIST, escribir, iconos }) {
  const simbolo = iconos.sprite(["heart"]).match(/viewBox="([^"]+)"><path d="([^"]+)"/);
  const [vx, vy, vw, vh] = simbolo[1].split(" ").map(Number);
  const svg = (relleno) => {
    // Corazón centrado sobre fondo rosa suave; `relleno` = parte del lienzo que ocupa el corazón
    const lado = 512, escala = (lado * relleno) / Math.max(vw, vh);
    const dx = (lado - vw * escala) / 2 - vx * escala, dy = (lado - vh * escala) / 2 - vy * escala;
    return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${lado}" height="${lado}" viewBox="0 0 ${lado} ${lado}">
      <rect width="${lado}" height="${lado}" fill="#fde7eb"/>
      <path d="${simbolo[2]}" fill="#d1ab96" transform="translate(${dx.toFixed(1)} ${dy.toFixed(1)}) scale(${escala.toFixed(4)})"/></svg>`);
  };
  for (const [nombre, tam, relleno] of [["icono-180.png", 180, 0.58], ["icono-192.png", 192, 0.58], ["icono-512.png", 512, 0.58], ["icono-maskable-512.png", 512, 0.46]]) {
    escribir(path.join(DIST, "admin", nombre), await sharp(svg(relleno)).resize(tam, tam).png({ compressionLevel: 9 }).toBuffer());
  }
  escribir(path.join(DIST, "admin", "manifest.webmanifest"), JSON.stringify({
    id: "/admin/", name: "Corazón de Coco · Panel", short_name: "Mi panel", description: "Panel de tu negocio: pedidos, rebanadas y avisos.",
    lang: "es-MX", start_url: "/admin/#/hoy", scope: "/admin/", display: "standalone", background_color: "#fcf9f5", theme_color: "#fcf9f5",
    icons: [
      { src: "/admin/icono-192.png", sizes: "192x192", type: "image/png" },
      { src: "/admin/icono-512.png", sizes: "512x512", type: "image/png" },
      { src: "/admin/icono-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  }, null, 2));
  escribir(path.join(DIST, "admin", "sw.js"), fs.readFileSync(path.join(SRC, "admin", "sw.js")));
}
