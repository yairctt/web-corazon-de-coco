// Presentaciones ([{ nombre, precio }]) y sabores (["Limón", …]) de un producto: compartido por el build
// (tarjeta, página, JSON-LD), el sitio (vista rápida y selectores) y el panel (editor y validación).
// Mismas reglas que presentaciones_validas() / sabores_validos() en SQL (migración 20261210000100_temporadas).
import { textoPrecioDesde } from "./sitio.mjs";

export const MAX_PRESENTACIONES = 20;
export const MAX_SABORES = 20;
export const LARGO_PRESENTACION = 60;
export const LARGO_SABOR = 80;
export const PRECIO_MAXIMO = 100000;

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const limpio = (t) => String(t ?? "").replace(/\s+/g, " ").trim();

/** Lista válida y limpia (descarta lo que no cumple; nunca lanza). */
export function normalizarPresentaciones(lista) {
  if (!Array.isArray(lista)) return [];
  return lista
    .map((x) => ({ nombre: limpio(x && x.nombre), precio: Number(x && x.precio) }))
    .filter((x) => x.nombre && x.nombre.length <= LARGO_PRESENTACION && Number.isFinite(x.precio) && x.precio >= 0 && x.precio <= PRECIO_MAXIMO)
    .slice(0, MAX_PRESENTACIONES);
}
export function normalizarSabores(lista) {
  if (!Array.isArray(lista)) return [];
  return lista.map(limpio).filter((s) => s && s.length <= LARGO_SABOR).slice(0, MAX_SABORES);
}

/**
 * Errores del editor del panel: { presentaciones?: texto, sabores?: texto }.
 * filas: [{ nombre, precio (texto del campo) }]; vacías del todo se ignoran.
 */
export function validarOpciones(presentaciones, sabores) {
  const errores = {};
  const filas = (presentaciones || []).filter((x) => limpio(x.nombre) || String(x.precio ?? "").trim() !== "");
  if (filas.length > MAX_PRESENTACIONES) errores.presentaciones = `Máximo ${MAX_PRESENTACIONES} presentaciones.`;
  else if (filas.some((x) => !limpio(x.nombre))) errores.presentaciones = "Escribe el nombre de cada presentación.";
  else if (filas.some((x) => limpio(x.nombre).length > LARGO_PRESENTACION)) errores.presentaciones = `Cada nombre: máximo ${LARGO_PRESENTACION} letras.`;
  else if (filas.some((x) => String(x.precio ?? "").trim() === "" || !(Number(x.precio) >= 0) || Number(x.precio) > PRECIO_MAXIMO)) errores.presentaciones = "Escribe el precio de cada presentación (solo números).";
  const s = (sabores || []).map(limpio).filter(Boolean);
  if (s.length > MAX_SABORES) errores.sabores = `Máximo ${MAX_SABORES} sabores.`;
  else if (s.some((x) => x.length > LARGO_SABOR)) errores.sabores = `Cada sabor: máximo ${LARGO_SABOR} letras.`;
  return errores;
}

/** Precio más bajo de las presentaciones (null si no hay). */
export const precioMinimo = (presentaciones) => {
  const p = normalizarPresentaciones(presentaciones);
  return p.length ? Math.min(...p.map((x) => x.precio)) : null;
};

/** «Desde $X»: con presentaciones, el mínimo; si no, el precio_desde capturado a mano. */
export const precioDesdeDe = (presentaciones, precioDesde) => precioMinimo(presentaciones) ?? (precioDesde ?? null);

/** "$345" / "$1,250.50" */
export function textoPrecio(n) {
  const v = Number(n);
  const dec = Number.isInteger(v) ? 0 : 2;
  return `$${v.toLocaleString("es-MX", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
}

/**
 * Mensaje de WhatsApp. Sin presentaciones ni sabores: el de siempre (cotizar).
 * Con alguno: "Hola, me interesa {producto} · {presentación} · {sabor}" (lo que no haya, se omite).
 */
export function mensajeWhatsapp(nombre, { presentacion = "", sabor = "", conOpciones = false } = {}) {
  if (!conOpciones) return `¡Hola! Me gustaría cotizar: ${nombre}. ¿Me comparten el precio y la disponibilidad?`;
  return `Hola, me interesa ${[nombre, presentacion, sabor].filter(Boolean).join(" · ")}`;
}

/**
 * Tabla de presentaciones + selectores (presentación si hay 2 o más, sabor si hay 2 o más).
 * Lo mismo en la página del producto (build) y en la vista rápida (src/js/opciones-producto.js).
 * Devuelve "" si el producto no tiene ninguna de las dos.
 */
export function htmlOpciones({ nombre, presentaciones, sabores, id = "op" }) {
  const p = normalizarPresentaciones(presentaciones);
  const s = normalizarSabores(sabores);
  if (!p.length && !s.length) return "";
  const tabla = p.length ? `
            <table class="producto-presentaciones">
              <caption class="sr-only">Presentaciones y precios</caption>
              <tbody>${p.map((x) => `
                <tr><th scope="row">${esc(x.nombre)}</th><td>${esc(textoPrecio(x.precio))}</td></tr>`).join("")}
              </tbody>
            </table>` : "";
  const selector = (clave, etiqueta, opciones) => `
              <label class="producto-selector" for="${id}-${clave}"><span>${etiqueta}</span>
                <select id="${id}-${clave}" data-opcion="${clave}">${opciones.map((o) => `<option value="${esc(o)}">${esc(o)}</option>`).join("")}</select>
              </label>`;
  const selectores = [
    p.length > 1 ? selector("presentacion", "Presentación", p.map((x) => x.nombre)) : "",
    s.length > 1 ? selector("sabor", "Sabor", s) : "",
  ].join("");
  const unSabor = s.length === 1 ? `
            <p class="producto-sabor-unico">Sabor: ${esc(s[0])}</p>` : "";
  return `
          <div class="producto-opciones" data-opciones data-nombre="${esc(nombre)}" data-presentacion="${esc(p.length ? p[0].nombre : "")}" data-sabor="${esc(s[0] || "")}">${tabla}${unSabor}${selectores ? `
            <div class="producto-selectores">${selectores}
            </div>` : ""}
          </div>`;
}

/** Elección actual de un bloque de opciones (o la predeterminada: la primera de cada lista). */
export function eleccion(presentaciones, sabores, { presentacion, sabor } = {}) {
  const p = normalizarPresentaciones(presentaciones);
  const s = normalizarSabores(sabores);
  return {
    presentacion: presentacion || (p[0] && p[0].nombre) || "",
    sabor: sabor || s[0] || "",
    conOpciones: p.length > 0 || s.length > 0,
  };
}

export { textoPrecioDesde };
