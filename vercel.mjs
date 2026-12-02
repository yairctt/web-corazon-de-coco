// Configuración de Vercel (reemplaza a vercel.json). Vercel la ejecuta al preparar cada despliegue,
// también los que lanza el panel con el Deploy Hook, así que las redirecciones guardadas en Supabase
// (slug cambiado, producto borrado u oculto) se vuelven redirecciones 308/307 reales.
// https://vercel.com/docs/project-configuration/vercel-ts
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** Redirecciones de la tabla "redirecciones". Si algo falla, el despliegue sigue con las fijas
 *  (y el build deja páginas de respaldo con redirección inmediata para esas URLs). */
function redireccionesDeSupabase() {
  if (process.env.CDC_SOLO_REDIRECCIONES_FIJAS) return []; // herramientas locales (scripts/lib/vercel-config.mjs)
  try {
    const salida = execFileSync(process.execPath, [fileURLToPath(new URL("./scripts/redirecciones-vercel.mjs", import.meta.url))], {
      encoding: "utf8", timeout: 40000, stdio: ["ignore", "pipe", "pipe"],
    });
    const lista = JSON.parse(salida);
    console.log(`vercel.mjs: ${lista.length} redirección(es) desde Supabase`);
    return lista;
  } catch (e) {
    console.warn(`vercel.mjs: no se pudieron leer las redirecciones de Supabase (${String(e.stderr || e.message).trim()}); solo se usan las fijas`);
    return [];
  }
}

const cabecerasSeguridad = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
];

export const config = {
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
    ...redireccionesDeSupabase(),
  ],
  headers: [
    { source: "/(.*)", headers: cabecerasSeguridad },
    { source: "/assets/(.*)", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
    { source: "/images/(.*)", headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" }] },
    { source: "/admin(.*)", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }, { key: "Cache-Control", value: "no-store" }] },
  ],
  // Horas en UTC: keepalive a las 6:00 de Cosamaloapan; respaldo los lunes a las 3:00
  crons: [
    { path: "/api/keepalive", schedule: "0 12 * * *" },
    { path: "/api/respaldo", schedule: "0 9 * * 1" },
  ],
};
