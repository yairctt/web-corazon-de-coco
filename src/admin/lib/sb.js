// Conexión con Supabase para el panel: sesión persistente y consultas con mensajes de error claros.
import { createClient } from "@supabase/supabase-js";

const meta = (n) => (document.querySelector(`meta[name="${n}"]`) || {}).content || "";
export const URL_SB = meta("cdc-supabase-url").replace(/\/+$/, "");

// La sesión se guarda en el teléfono y se renueva sola: no hay que volver a entrar cada vez.
export const sb = createClient(URL_SB, meta("cdc-supabase-clave"), {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: "cdc-panel-sesion" },
});

/** URL pública de una foto del bucket "fotos". */
export const urlFoto = (ruta) => (ruta ? `${URL_SB}/storage/v1/object/public/fotos/${String(ruta).split("/").map(encodeURIComponent).join("/")}` : "");

// ----------------------------------------------------------------------------- Errores
export class ErrorPanel extends Error {
  constructor(mensaje, original) { super(mensaje); this.original = original; }
}

const esDeSesion = (e) => {
  if (!e) return false;
  const t = `${e.code || ""} ${e.message || ""} ${e.status || ""}`;
  return /PGRST301|PGRST303|JWT|jwt|401|not authenticated|Auth session missing/i.test(t);
};

/** Mensaje sin tecnicismos para un error de Supabase. */
export function mensajeError(e) {
  if (!e) return "Algo salió mal. Intenta de nuevo.";
  if (e instanceof ErrorPanel) return e.message;
  const msg = String(e.message || "");
  if (!navigator.onLine || /Failed to fetch|NetworkError|Load failed|network/i.test(msg)) return "Sin conexión. Revisa tu internet e intenta de nuevo.";
  // Reglas de la base de datos (código P0001 con un mensaje corto)
  if (e.code === "P0001") {
    const reglas = {
      sin_existencias: "No alcanzan las piezas de una rebanada. Ajusta el inventario en “Hoy” o la cantidad.",
      rebanada_no_existe: "Esa rebanada ya no existe.",
      cantidad_invalida: "La cantidad no es válida (de 0 a 999).",
      motivo_invalido: "Algo salió mal. Intenta de nuevo.",
    };
    if (reglas[msg]) return reglas[msg];
  }
  switch (e.code) {
    case "23505": return "Ya existe uno con ese nombre o dirección. Usa otro.";
    case "23503": return "No se puede borrar porque otros datos dependen de él (por ejemplo, una categoría con productos).";
    case "23514": { // reglas de los datos del pedido (CHECK de la base de datos)
      const reglas = {
        pedidos_cliente_valido: "Revisa el nombre del cliente: de 2 a 60 letras (puede llevar espacios, punto, guion o apóstrofo).",
        pedidos_telefono_valido: "Revisa el teléfono: deben ser 10 dígitos.",
        pedidos_correo_valido: "Revisa el correo: debe verse como nombre@ejemplo.com, sin espacios.",
        pedidos_motivo_valido: "El motivo es muy largo o tiene caracteres no permitidos (máximo 200).",
        pedidos_direccion_valida: "Revisa la dirección: de 5 a 200 caracteres.",
        pedidos_colonia_valida: "Revisa la colonia: de 2 a 60 caracteres.",
        pedidos_notas_validas: "Las notas son muy largas (máximo 1000 caracteres).",
        pedidos_cotizacion_textos: "La dedicatoria o los cambios del pastel no tienen un formato válido.",
        pedido_items_cantidad_check: "Cada rebanada puede llevar de 1 a 20 piezas.",
      };
      const regla = Object.keys(reglas).find((k) => msg.includes(k));
      if (!regla) return "Algún dato no es válido. Revisa los campos marcados.";
      // Un pedido anterior a estas reglas puede fallar al cambiarle el estado: se explica cómo arreglarlo
      return regla.startsWith("pedidos_") ? `${reglas[regla]} Si es un pedido anterior, ábrelo, corrige ese dato y guarda.` : reglas[regla];
    }
    case "42501": return "Tu cuenta no tiene permiso para hacer esto.";
  }
  if (/Payload too large|exceeded the maximum allowed size/i.test(msg)) return "La foto es demasiado pesada. Intenta con otra.";
  if (/mime type|not supported/i.test(msg)) return "Ese tipo de archivo no se puede subir. Usa una foto JPG o WebP.";
  if (/Invalid login credentials/i.test(msg)) return "El correo o la contraseña no coinciden.";
  if (/Email rate limit|rate limit/i.test(msg)) return "Demasiados intentos seguidos. Espera unos minutos e intenta de nuevo.";
  return "Algo salió mal. Intenta de nuevo.";
}

// ----------------------------------------------------------------------------- Sesión vencida
// Si la sesión venció a media edición, se pide la contraseña en una capa encima del formulario
// (lo escrito sigue ahí) y la operación se reintenta sola.
let reingresoPendiente = null;
let pedirReingreso = async () => false;
export function alPedirReingreso(fn) { pedirReingreso = fn; }

async function asegurarSesion() {
  if (!reingresoPendiente) reingresoPendiente = pedirReingreso().finally(() => { reingresoPendiente = null; });
  return reingresoPendiente;
}

/**
 * Ejecuta una consulta de Supabase (fn devuelve el query builder o una promesa {data, error}).
 * Lanza ErrorPanel con un mensaje claro; si la sesión venció, pide entrar de nuevo y reintenta.
 */
export async function q(fn) {
  const { data: actual } = await sb.auth.getSession();
  if (!actual.session && !(await asegurarSesion())) throw new ErrorPanel("Necesitas entrar de nuevo para continuar. Lo que escribiste sigue guardado.");
  for (let intento = 0; intento < 2; intento++) {
    let r;
    try { r = await fn(); } catch (e) { r = { error: e }; }
    if (!r.error) return r.data;
    if (intento === 0 && esDeSesion(r.error)) {
      const { data } = await sb.auth.refreshSession().catch(() => ({ data: {} }));
      if (data && data.session) continue;
      if (await asegurarSesion()) continue;
    }
    throw new ErrorPanel(mensajeError(r.error), r.error);
  }
}

/** ¿El usuario de la sesión está en admins? */
export async function esAdmin() {
  const { data, error } = await sb.rpc("es_admin");
  return !error && data === true;
}

/** Correo de la sesión actual (para el formulario de reingreso). */
export async function correoSesion() {
  const { data } = await sb.auth.getSession();
  return (data.session && data.session.user.email) || localStorage.getItem("cdc-panel-correo") || "";
}
