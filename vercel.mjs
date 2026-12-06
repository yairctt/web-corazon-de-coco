// Configuración de Vercel (reemplaza a vercel.json). Vercel la ejecuta al preparar cada despliegue,
// también los que lanza el panel con el Deploy Hook, así que las redirecciones guardadas en Supabase
// (slug cambiado, producto borrado u oculto) se vuelven redirecciones 308/307 reales.
// https://vercel.com/docs/project-configuration/vercel-ts
//
// Reglas para no romper el despliegue (las comprueba `npm run check:vercel`):
//  - Vercel empaqueta este archivo en .vercel/ antes de ejecutarlo: las rutas se resuelven desde la carpeta del
//    proyecto (process.cwd()), nunca con import.meta.url.
//  - Tiene 10 segundos para terminar: la consulta a Supabase tiene su propio límite de 6 s.
//  - Cada regla de "headers" es { source, headers: [{ key, value }] }, escrita tal cual (sin variables compartidas).
import { execFileSync } from "node:child_process";
import path from "node:path";

/** Redirecciones de la tabla "redirecciones". Si algo falla, el despliegue sigue con las fijas
 *  (y el build deja páginas de respaldo con redirección inmediata para esas URLs). */
function redireccionesDeSupabase() {
  if (process.env.CDC_SOLO_REDIRECCIONES_FIJAS) return []; // herramientas locales (scripts/lib/vercel-config.mjs)
  try {
    const salida = execFileSync(process.execPath, [path.join(process.cwd(), "scripts", "redirecciones-vercel.mjs")], {
      encoding: "utf8", timeout: 6000, stdio: ["ignore", "pipe", "pipe"],
    });
    const lista = JSON.parse(salida);
    return Array.isArray(lista) ? lista : [];
  } catch (e) {
    console.warn(`vercel.mjs: no se pudieron leer las redirecciones de Supabase (${String(e.stderr || e.message).trim().split("\n")[0]}); solo se usan las fijas`);
    return [];
  }
}

const dinamicas = redireccionesDeSupabase();

const configuracion = {
  framework: null,
  buildCommand: "npm run build",
  outputDirectory: "dist",
  cleanUrls: true,
  redirects: [
    { source: "/:path*", has: [{ type: "host", value: "corazondcoco.com" }], destination: "https://www.corazondcoco.com/:path*", permanent: true },
    { source: "/product", destination: "/catalogo", permanent: true },
    { source: "/product.html", destination: "/catalogo", permanent: true },
    { source: "/about", destination: "/nosotros", permanent: true },
    { source: "/about.html", destination: "/nosotros", permanent: true },
    { source: "/contact", destination: "/contacto", permanent: true },
    { source: "/contact.html", destination: "/contacto", permanent: true },
  ].concat(dinamicas.map((r) => ({ source: r.source, destination: r.destination, permanent: r.permanent !== false }))),
  // /pedido/<token> muestra la página de seguimiento (el token lo lee el navegador)
  rewrites: [{ source: "/pedido/:token", destination: "/pedido" }],
  headers: [
    {
      source: "/(.*)",
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
      ],
    },
    {
      source: "/assets/(.*)",
      headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
    },
    {
      source: "/images/(.*)",
      headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" }],
    },
    {
      // Versión del despliegue: el panel la consulta para saber cuándo terminó de publicarse
      source: "/version.json",
      headers: [{ key: "Cache-Control", value: "no-store" }],
    },
    {
      // Seguimiento de pedidos: el token de la URL no se indexa, no se guarda en caché ni sale como referer
      source: "/pedido(.*)",
      headers: [
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "Cache-Control", value: "no-store" },
      ],
    },
    {
      source: "/admin(.*)",
      headers: [
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
        { key: "Cache-Control", value: "no-store" },
      ],
    },
  ],
  // Horas en UTC: keepalive a las 6:00 de Cosamaloapan; respaldo los lunes a las 3:00
  crons: [
    { path: "/api/keepalive", schedule: "0 12 * * *" },
    { path: "/api/respaldo", schedule: "0 9 * * 1" },
  ],
};

// Objeto JSON puro (sin referencias compartidas ni valores especiales), tal como se valida
export const config = JSON.parse(JSON.stringify(configuracion));
export default config;

// Diagnóstico en el registro del build de Vercel
console.log(`vercel.mjs: ${config.redirects.length} redirecciones (${dinamicas.length} desde Supabase), ${config.headers.length} reglas de cabeceras, ${config.crons.length} crons`);
