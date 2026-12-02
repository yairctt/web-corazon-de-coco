// Contenido del sitio desde Supabase (solo lectura, clave publishable: RLS deja ver solo lo publicado).
//
// ¿Qué proyecto se usa?
//   - En Vercel: SUPABASE_URL y SUPABASE_PUBLISHABLE_KEY del entorno del proyecto (producción).
//   - En local: .env. Por defecto el proyecto dev (SUPABASE_DEV_*); con CDC_DATOS=prod se usa producción.
// Si Supabase no responde, el build falla: nunca se publica un catálogo vacío (Vercel mantiene la versión anterior).
import { leerEnv } from "./entorno.mjs";
import { COLUMNAS_REBANADA_PUBLICA } from "../../src/js/comun/sitio.mjs";

export function fuenteDatos() {
  const env = leerEnv();
  const quiere = process.env.CDC_DATOS || (env.SUPABASE_DEV_URL ? "dev" : "prod");
  const f = quiere === "dev"
    ? { nombre: "dev", url: env.SUPABASE_DEV_URL, clave: env.SUPABASE_DEV_PUBLISHABLE_KEY }
    : { nombre: "producción", url: env.SUPABASE_URL, clave: env.SUPABASE_PUBLISHABLE_KEY };
  if (!f.url || !f.clave) {
    throw new Error(`Faltan las variables de Supabase (${quiere === "dev" ? "SUPABASE_DEV_URL / SUPABASE_DEV_PUBLISHABLE_KEY" : "SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY"}).`);
  }
  // Clave pública de Cloudflare Turnstile para el formulario de pedidos (en local, la de prueba de .env)
  return { ...f, url: f.url.replace(/\/+$/, ""), turnstile: env.TURNSTILE_SITE_KEY || "" };
}

async function consultar(fuente, tabla, query) {
  const url = `${fuente.url}/rest/v1/${tabla}?${query}`;
  let ultimoError;
  for (let intento = 1; intento <= 3; intento++) {
    try {
      const res = await fetch(url, { headers: { apikey: fuente.clave, Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
      return await res.json();
    } catch (e) {
      ultimoError = e;
      await new Promise((r) => setTimeout(r, intento * 1500));
    }
  }
  throw new Error(`No se pudo leer "${tabla}" de Supabase (${fuente.nombre}): ${ultimoError.message}`);
}

/** URL pública de un archivo del bucket "fotos". */
export const urlFoto = (fuente, ruta) => `${fuente.url}/storage/v1/object/public/fotos/${ruta.split("/").map(encodeURIComponent).join("/")}`;

/**
 * Lee todo el contenido publicado.
 * Devuelve { categorias, productos, rebanadas, ajustes, promociones, redirecciones }.
 */
export async function leerContenido(fuente) {
  const [categorias, productos, rebanadas, ajustes, promociones, redirecciones] = await Promise.all([
    consultar(fuente, "categorias", "select=id,slug,nombre,h1,titulo_seo,descripcion_seo,intro,orden&order=orden.asc,nombre.asc"),
    consultar(fuente, "productos", "select=id,categoria_id,slug,nombre,descripcion,etiqueta,foto,destacado,orden&order=orden.asc,nombre.asc"),
    consultar(fuente, "rebanadas", `select=${COLUMNAS_REBANADA_PUBLICA}&order=orden.asc,nombre.asc`),
    consultar(fuente, "ajustes", "select=*&id=eq.1"),
    consultar(fuente, "promociones", "select=id,titulo,texto,foto,boton_texto,boton_url,inicio,fin,orden&order=orden.asc,inicio.asc"),
    consultar(fuente, "redirecciones", "select=origen,destino,permanente&order=origen.asc"),
  ]);
  if (!ajustes.length) throw new Error("La tabla ajustes está vacía en Supabase.");
  return { categorias, productos, rebanadas, ajustes: ajustes[0], promociones, redirecciones };
}
