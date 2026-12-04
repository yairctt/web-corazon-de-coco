// Borradores: lo que se escribe en un formulario se guarda en el teléfono mientras se escribe.
// Si la sesión vence, se cierra la app o se va la señal, al volver a abrir el formulario se recupera.
//
// Botón "Guardar" (controlarBoton en ui.js): activo solo si hay cambios respecto a lo guardado y los campos son
// válidos; tras guardar (limpiar()) vuelve a desactivarse.
// Si hay cambios sin guardar, app.js pregunta antes de cambiar de pantalla (hayCambiosSinGuardar()).
import { controlarBoton } from "./ui.js";
const PREFIJO = "cdc-borrador:";
const leer = (clave) => { try { return JSON.parse(localStorage.getItem(PREFIJO + clave)); } catch { return null; } };
const guardar = (clave, valor) => { try { localStorage.setItem(PREFIJO + clave, JSON.stringify(valor)); } catch { /* sin espacio */ } };
export const borrarBorrador = (clave) => { try { localStorage.removeItem(PREFIJO + clave); } catch { /* nada */ } };

function capturar(form) {
  const v = {};
  for (const el of form.elements) {
    if (!el.name || el.type === "file" || el.dataset.sinBorrador !== undefined) continue;
    if (el.type === "checkbox") {
      if (el.dataset.lista !== undefined) { (v[el.name] ||= []); if (el.checked) v[el.name].push(el.value); }
      else v[el.name] = el.checked;
    } else if (el.type === "radio") { if (el.checked) v[el.name] = el.value; }
    else v[el.name] = el.value;
  }
  return v;
}

function aplicar(form, v) {
  for (const el of form.elements) {
    if (!el.name || !(el.name in v) || el.type === "file") continue;
    const val = v[el.name];
    if (el.type === "checkbox") el.checked = el.dataset.lista !== undefined ? (val || []).includes(el.value) : !!val;
    else if (el.type === "radio") el.checked = el.value === val;
    else el.value = val ?? "";
  }
  form.dispatchEvent(new Event("borrador-restaurado"));
}

const activos = new Set();
/** ¿Algún formulario abierto tiene cambios sin guardar? */
export const hayCambiosSinGuardar = () => [...activos].some((b) => b.sucio);
/** Otros cambios pendientes (p. ej. "Cambiar orden"): sucio() -> boolean. Devuelve la función para quitarlo. */
export function registrarPendiente(sucio) {
  const c = { get sucio() { return sucio(); }, descartar() {} };
  activos.add(c);
  return () => activos.delete(c);
}
/** Al salir sin guardar: se borran los borradores de los formularios abiertos (lo escrito se descarta). */
export const descartarCambios = () => { for (const b of activos) b.descartar(); };

/**
 * Vincula un formulario con su borrador y con su botón "Guardar".
 * opciones: { boton (por defecto el type=submit), validar(datos) -> { campo: mensaje } }
 * Devuelve { sucio, limpiar(), marcar(), revisar(), soltar() }: limpiar() va después de guardar con éxito.
 * Si hay un borrador distinto de lo guardado, se restaura y se avisa con opción de descartarlo.
 */
export function vincularBorrador(form, clave, { boton = form.querySelector("[type=submit]"), validar = () => ({}) } = {}) {
  const original = capturar(form);
  let base = JSON.stringify(original);
  const previo = leer(clave);
  const sucio = () => JSON.stringify(capturar(form)) !== base;
  let revisar = () => {};
  if (previo && JSON.stringify(previo.v) !== base) {
    aplicar(form, previo.v);
    const aviso = document.createElement("div");
    aviso.className = "aviso ambar";
    aviso.setAttribute("role", "status");
    aviso.innerHTML = `<i class="fa fa-history"></i><span>Recuperamos lo que estabas escribiendo y no se había guardado. <button type="button" class="btn-texto">Descartar</button></span>`;
    aviso.querySelector("button").addEventListener("click", () => {
      aplicar(form, original);
      borrarBorrador(clave);
      aviso.remove();
      revisar();
    });
    form.prepend(aviso);
  }
  let t;
  const alCambiar = () => {
    clearTimeout(t);
    t = setTimeout(() => (sucio() ? guardar(clave, { v: capturar(form), en: Date.now() }) : borrarBorrador(clave)), 300);
  };
  form.addEventListener("input", alCambiar);
  form.addEventListener("change", alCambiar);
  ({ revisar } = controlarBoton(form, { boton, validar, hayCambios: sucio }));
  const antesDeSalir = (e) => { if (sucio()) { e.preventDefault(); e.returnValue = ""; } };
  window.addEventListener("beforeunload", antesDeSalir);
  const control = {
    get sucio() { return sucio(); },
    /** Llamar después de guardar con éxito: lo actual pasa a ser lo guardado y "Guardar" se desactiva. */
    limpiar() { clearTimeout(t); borrarBorrador(clave); base = JSON.stringify(capturar(form)); revisar(); },
    /** Guarda ya (p. ej. un cambio hecho por código, como una foto nueva). */
    marcar() { alCambiar(); revisar(); },
    /** Vuelve a calcular el estado del botón. */
    revisar: () => revisar(),
    descartar() { clearTimeout(t); borrarBorrador(clave); base = JSON.stringify(capturar(form)); },
    soltar() { clearTimeout(t); window.removeEventListener("beforeunload", antesDeSalir); activos.delete(control); },
  };
  activos.add(control);
  form.addEventListener("borrador-restaurado", () => revisar());
  return control;
}
