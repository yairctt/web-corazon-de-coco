// Contenido del sitio desde Supabase (solo lectura, clave publishable: RLS deja ver solo lo publicado).
//
// ¿Qué proyecto se usa?
//   - En Vercel: SOLO SUPABASE_URL y SUPABASE_PUBLISHABLE_KEY del entorno del despliegue (Production o Preview).
//     Las variables *_DEV_* se ignoran siempre en Vercel. En Production, si la URL no es la del proyecto de
//     producción (SUPABASE_REF en site.config.mjs), el build se detiene: nunca se publica el sitio con dev.
//   - En local: .env. Por defecto el proyecto dev (SUPABASE_DEV_*); con CDC_DATOS=prod se usa producción.
// Si Supabase no responde, el build falla: nunca se publica un catálogo vacío (Vercel mantiene la versión anterior).
import { leerEnv } from "./entorno.mjs";
import { COLUMNAS_REBANADA_PUBLICA } from "../../src/js/comun/sitio.mjs";
import { SUPABASE_REF } from "../site.config.mjs";

/** Referencia del proyecto a partir de su URL (https://<ref>.supabase.co). */
export const refDe = (url) => { try { return new URL(url).hostname.split(".")[0]; } catch { return ""; } };
const nombreDe = (ref) => (ref === SUPABASE_REF.produccion ? "producción" : ref === SUPABASE_REF.dev ? "dev" : `desconocido (${ref || "sin URL"})`);

export function fuenteDatos(entorno = process.env) {
  let url, clave, turnstile;
  if (entorno.VERCEL) {
    url = entorno.SUPABASE_URL;
    clave = entorno.SUPABASE_PUBLISHABLE_KEY;
    turnstile = entorno.TURNSTILE_SITE_KEY;
    if (!url || !clave) throw new Error("Faltan SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY en las variables de este entorno de Vercel.");
    if (entorno.VERCEL_ENV === "production" && refDe(url) !== SUPABASE_REF.produccion) {
      throw new Error(`ALTO: el despliegue de Production usaría el proyecto de Supabase ${nombreDe(refDe(url))}, no el de producción. ` +
        "Revisa SUPABASE_URL y SUPABASE_PUBLISHABLE_KEY en Vercel → Settings → Environment Variables (Production).");
    }
    if (entorno.SUPABASE_DEV_URL) console.warn("  Aviso: SUPABASE_DEV_URL está definida en Vercel; se ignora (bórrala: en Vercel no se usa).");
  } else {
    const env = leerEnv();
    const quiere = entorno.CDC_DATOS || (env.SUPABASE_DEV_URL ? "dev" : "prod");
    url = quiere === "dev" ? env.SUPABASE_DEV_URL : env.SUPABASE_URL;
    clave = quiere === "dev" ? env.SUPABASE_DEV_PUBLISHABLE_KEY : env.SUPABASE_PUBLISHABLE_KEY;
    turnstile = env.TURNSTILE_SITE_KEY;
    if (!url || !clave) {
      throw new Error(`Faltan las variables de Supabase (${quiere === "dev" ? "SUPABASE_DEV_URL / SUPABASE_DEV_PUBLISHABLE_KEY" : "SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY"}).`);
    }
  }
  // turnstile: clave pública de Cloudflare Turnstile para el formulario de pedidos (en local, la de prueba de .env)
  return { nombre: nombreDe(refDe(url)), url: url.replace(/\/+$/, ""), clave, turnstile: turnstile || "" };
}

async function consultar(fuente, tabla, query, { intentos = 3 } = {}) {
  const url = `${fuente.url}/rest/v1/${tabla}?${query}`;
  let ultimoError;
  for (let intento = 1; intento <= intentos; intento++) {
    try {
      const res = await fetch(url, { headers: { apikey: fuente.clave, Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
      return await res.json();
    } catch (e) {
      ultimoError = e;
      if (intento < intentos) await new Promise((r) => setTimeout(r, intento * 1500));
    }
  }
  throw new Error(`No se pudo leer "${tabla}" de Supabase (${fuente.nombre}): ${ultimoError.message}`);
}

/** URL pública de un archivo del bucket "fotos". */
export const urlFoto = (fuente, ruta) => `${fuente.url}/storage/v1/object/public/fotos/${ruta.split("/").map(encodeURIComponent).join("/")}`;

/**
 * Lee todo el contenido publicado.
 * Devuelve { categorias, productos, rebanadas, ajustes, promociones, redirecciones, rebanadasAgotadasHoy }.
 */
export async function leerContenido(fuente) {
  const [categorias, productos, rebanadas, ajustes, promociones, redirecciones] = await Promise.all([
    consultar(fuente, "categorias", "select=id,slug,nombre,h1,titulo_seo,descripcion_seo,intro,orden,temporada,mostrar_en_inicio,texto_inicio&order=orden.asc,nombre.asc"),
    consultar(fuente, "productos", "select=id,categoria_id,slug,nombre,descripcion,etiqueta,precio_desde,presentaciones,sabores,foto,destacado,orden&order=orden.asc,nombre.asc"),
    consultar(fuente, "rebanadas", `select=${COLUMNAS_REBANADA_PUBLICA}&order=orden.asc,nombre.asc`),
    consultar(fuente, "ajustes", "select=*&id=eq.1"),
    consultar(fuente, "promociones", "select=id,titulo,texto,foto,boton_texto,boton_url,inicio,fin,orden&order=orden.asc,inicio.asc"),
    consultar(fuente, "redirecciones", "select=origen,destino,permanente&order=origen.asc"),
  ]);
  if (!ajustes.length) throw new Error("La tabla ajustes está vacía en Supabase.");
  // ¿Hay rebanadas del menú agotadas (aunque estén ocultas)? Solo cambia el título de la franja "sin rebanadas":
  // si la función aún no existe en ese proyecto (migración pendiente), null y el build sigue.
  const rebanadasAgotadasHoy = await consultar(fuente, "rpc/rebanadas_agotadas_hoy", "", { intentos: 1 }).catch(() => null);
  return { categorias, productos, rebanadas, ajustes: ajustes[0], promociones, redirecciones, rebanadasAgotadasHoy };
}
