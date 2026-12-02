// Acceso de solo lectura a Supabase desde el sitio público (clave publishable en <meta>; RLS decide qué se ve).

const meta = (n) => (document.querySelector(`meta[name="${n}"]`) || {}).content || "";
export const URL_SB = meta("cdc-supabase-url").replace(/\/+$/, "");
const CLAVE = meta("cdc-supabase-clave");
export const supabaseDisponible = !!(URL_SB && CLAVE);

/**
 * Llama a la API REST de Supabase con límite de tiempo. Devuelve los datos, o null si falla.
 *   rest("ajustes?select=*&id=eq.1")
 *   rest("rpc/fechas_no_disponibles", { metodo: "POST", cuerpo: { desde, hasta } })
 */
export async function rest(ruta, { timeout = 5000, metodo = "GET", cuerpo } = {}) {
  if (!supabaseDisponible) return null;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(`${URL_SB}/rest/v1/${ruta}`, {
      method: metodo,
      headers: { apikey: CLAVE, Accept: "application/json", ...(cuerpo ? { "Content-Type": "application/json" } : {}) },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      signal: ctrl.signal,
    });
    return res.ok ? await res.json() : null;
  } catch (e) {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** URL pública de un archivo del bucket "fotos". */
export const urlFoto = (ruta) => `${URL_SB}/storage/v1/object/public/fotos/${String(ruta).split("/").map(encodeURIComponent).join("/")}`;
