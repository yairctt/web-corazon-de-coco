// Piezas de interfaz del panel: avisos (toasts), confirmaciones, hojas inferiores y formatos.
import { esc } from "../../js/comun/sitio.mjs";
import { MESES, DIAS_SEMANA, partes, diaSemana, hoyMx, sumarDias } from "../../js/comun/fechas.mjs";

export { esc };
export const $ = (sel, raiz = document) => raiz.querySelector(sel);
export const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];

// ----------------------------------------------------------------------------- Formatos
const fmtDinero = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 2, minimumFractionDigits: 0 });
export const dinero = (n) => (n === null || n === undefined || n === "" ? "" : fmtDinero.format(Number(n)));

/** "2026-12-07" -> "lunes 7 de diciembre" (o "hoy" / "mañana") */
export function fechaAmigable(iso, { relativa = true } = {}) {
  if (!iso) return "";
  const hoy = hoyMx();
  if (relativa && iso === hoy) return "hoy";
  if (relativa && iso === sumarDias(hoy, 1)) return "mañana";
  if (relativa && iso === sumarDias(hoy, -1)) return "ayer";
  const { dia, mes, anio } = partes(iso);
  const conAnio = anio !== partes(hoy).anio ? ` de ${anio}` : "";
  return `${DIAS_SEMANA[diaSemana(iso)]} ${dia} de ${MESES[mes]}${conAnio}`;
}

/** "14:30:00" -> "2:30 PM" */
export function hora(h) {
  if (!h) return "";
  const [hh, mm] = h.split(":").map(Number);
  return `${hh % 12 === 0 ? 12 : hh % 12}:${String(mm).padStart(2, "0")} ${hh >= 12 ? "PM" : "AM"}`;
}

/** Fecha y hora de un timestamptz en hora de Cosamaloapan: "7 dic, 9:00 AM" */
export function momento(ts) {
  if (!ts) return "";
  return new Intl.DateTimeFormat("es-MX", { timeZone: "America/Mexico_City", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(ts));
}

/** Número de WhatsApp para wa.me a partir de lo que se escribió (10 dígitos de México -> 52 + número). */
export function numeroWhatsApp(tel) {
  let d = String(tel || "").replace(/\D/g, "");
  if (d.length === 10) d = "52" + d;
  if (d.length === 13 && d.startsWith("521")) d = "52" + d.slice(3);
  return d.length >= 11 && d.length <= 15 ? d : "";
}

// ----------------------------------------------------------------------------- Toasts
let contenedorToasts;
/** Aviso breve. opciones: { error, accion: "Deshacer", alAccion: fn, duracion } */
export function toast(mensaje, { error = false, accion, alAccion, duracion } = {}) {
  if (!contenedorToasts) {
    contenedorToasts = document.createElement("div");
    contenedorToasts.className = "toasts";
    contenedorToasts.setAttribute("aria-live", "polite");
    document.body.appendChild(contenedorToasts);
  }
  // Un aviso a la vez: el nuevo reemplaza al anterior (no se apilan ni tapan la pantalla)
  contenedorToasts.replaceChildren();
  const t = document.createElement("div");
  t.className = "toast" + (error ? " error" : "");
  t.setAttribute("role", error ? "alert" : "status");
  t.innerHTML = `<span class="texto-toast">${esc(mensaje)}</span>${accion ? `<button type="button">${esc(accion)}</button>` : ""}`;
  const cerrar = () => t.remove();
  if (accion) t.querySelector("button").addEventListener("click", () => { cerrar(); alAccion && alAccion(); });
  contenedorToasts.appendChild(t);
  setTimeout(cerrar, duracion || (accion ? 6000 : error ? 5000 : 2800));
}
export const toastError = (e) => toast(e && e.message ? e.message : String(e), { error: true });

// ----------------------------------------------------------------------------- Hojas y confirmaciones
/**
 * Abre una hoja inferior con el HTML dado. Devuelve { capa, hoja, cerrar }.
 * Se cierra con Escape o tocando fuera (salvo bloqueante: true). El foco vuelve a donde estaba.
 */
export function abrirHoja(html, { etiqueta = "", bloqueante = false, alCerrar } = {}) {
  const previo = document.activeElement;
  const capa = document.createElement("div");
  capa.className = "capa";
  capa.innerHTML = `<div class="hoja" role="dialog" aria-modal="true" aria-label="${esc(etiqueta)}" tabindex="-1">${html}</div>`;
  const hoja = capa.firstElementChild;
  let cerrada = false;
  const cerrar = (valor) => {
    if (cerrada) return;
    cerrada = true;
    capa.remove();
    document.removeEventListener("keydown", tecla, true);
    if (previo && previo.focus) previo.focus({ preventScroll: true });
    alCerrar && alCerrar(valor);
  };
  const tecla = (e) => {
    if (e.key === "Escape" && !bloqueante) { e.stopPropagation(); cerrar(); }
    if (e.key === "Tab") { // el foco no sale de la hoja
      const f = $$("button, a[href], input, select, textarea, [tabindex]:not([tabindex='-1'])", hoja).filter((x) => !x.disabled && x.offsetParent !== null);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  };
  if (!bloqueante) capa.addEventListener("click", (e) => { if (e.target === capa) cerrar(); });
  document.addEventListener("keydown", tecla, true);
  document.body.appendChild(capa);
  const primero = hoja.querySelector("[autofocus]") || hoja;
  primero.focus({ preventScroll: true });
  return { capa, hoja, cerrar };
}

/** Pregunta antes de una acción. Devuelve true/false. */
export function confirmar({ titulo, texto = "", si = "Sí", no = "Cancelar", peligro = false }) {
  return new Promise((resolver) => {
    const { hoja, cerrar } = abrirHoja(`
      <h2>${esc(titulo)}</h2>
      ${texto ? `<p>${esc(texto)}</p>` : ""}
      <div class="botones">
        <button type="button" class="btn secundario" data-r="no">${esc(no)}</button>
        <button type="button" class="btn ${peligro ? "peligro-lleno" : ""}" data-r="si" autofocus>${esc(si)}</button>
      </div>`, { etiqueta: titulo, alCerrar: (v) => resolver(v === true) });
    hoja.addEventListener("click", (e) => {
      const b = e.target.closest("[data-r]");
      if (b) cerrar(b.dataset.r === "si");
    });
  });
}

/** Marca un botón como ocupado (spinner, sin doble envío) mientras corre la promesa. */
export async function ocupado(boton, fn) {
  if (!boton) return fn();
  const texto = boton.innerHTML;
  boton.setAttribute("aria-busy", "true");
  boton.disabled = true;
  boton.innerHTML = `<i class="fa fa-spinner girando" aria-hidden="true"></i> ${esc(boton.textContent.trim())}`;
  try { return await fn(); } finally {
    boton.removeAttribute("aria-busy");
    boton.disabled = false;
    boton.innerHTML = texto;
  }
}

export const cargandoHtml = (texto = "Cargando…") => `<div class="cargando" role="status"><i class="fa fa-spinner girando"></i><span>${esc(texto)}</span></div>`;
export const esqueletos = (n = 4) => `<div aria-hidden="true">${'<div class="esqueleto"></div>'.repeat(n)}</div><span class="sr-only" role="status">Cargando…</span>`;

/** Mensaje de error con botón para reintentar dentro de un contenedor. */
export function errorConReintento(contenedor, error, reintentar) {
  contenedor.innerHTML = `<div class="vacio" role="alert"><i class="fa fa-exclamation-circle"></i><p>${esc(error.message || "No se pudo cargar.")}</p>
    <p style="margin-top:12px"><button type="button" class="btn secundario chico">Intentar de nuevo</button></p></div>`;
  contenedor.querySelector("button").addEventListener("click", reintentar);
}

/** Lee un formulario como objeto (las casillas sin marcar quedan en false). */
export function leerFormulario(form) {
  const datos = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === "checkbox") {
      if (el.dataset.lista !== undefined) { (datos[el.name] ||= []); if (el.checked) datos[el.name].push(el.value); }
      else datos[el.name] = el.checked;
    } else if (el.type === "radio") { if (el.checked) datos[el.name] = el.value; }
    else datos[el.name] = el.value;
  }
  return datos;
}

/** Muestra errores junto a los campos: { nombre: "mensaje" }. Devuelve true si no hay errores. */
export function marcarErrores(form, errores) {
  $$(".error-campo", form).forEach((e) => e.remove());
  $$("[aria-invalid]", form).forEach((e) => e.removeAttribute("aria-invalid"));
  const claves = Object.keys(errores);
  for (const k of claves) {
    const campo = form.elements[k];
    const el = campo && (campo.length && !campo.tagName ? campo[0] : campo);
    if (!el) continue;
    el.setAttribute("aria-invalid", "true");
    const id = `error-${k}`;
    el.setAttribute("aria-describedby", id);
    const msg = document.createElement("div");
    msg.className = "error-campo";
    msg.id = id;
    msg.textContent = errores[k];
    (el.closest(".campo") || el.parentElement).appendChild(msg);
  }
  if (claves.length) {
    const primero = form.elements[claves[0]];
    (primero && (primero.focus ? primero : primero[0]))?.focus();
  }
  return claves.length === 0;
}

/**
 * Botón principal de un formulario según su estado: activo solo si hay cambios (hayCambios()) y los campos son
 * válidos (validar(datos) -> { campo: mensaje }). Desactivado lleva aria-disabled (se puede tocar: enfoca el primer
 * campo por corregir o avisa que no hay cambios). Guardando (ocupado) no admite otro envío.
 * El submit se revisa en fase de captura, antes que el de la pantalla. Devuelve { revisar, errores }.
 */
export function controlarBoton(form, { boton = form.querySelector("[type=submit]"), validar = () => ({}), hayCambios = () => true } = {}) {
  const errores = () => { try { return validar(leerFormulario(form)) || {}; } catch { return {}; } };
  const revisar = () => {
    if (!boton) return;
    if (hayCambios() && !Object.keys(errores()).length) boton.removeAttribute("aria-disabled");
    else boton.setAttribute("aria-disabled", "true");
  };
  form.addEventListener("input", revisar);
  form.addEventListener("change", revisar);
  form.addEventListener("submit", (e) => {
    if (!boton) return;
    const guardando = boton.disabled || boton.getAttribute("aria-busy") === "true";
    const errs = errores();
    const cambios = hayCambios();
    if (!guardando && cambios && !Object.keys(errs).length) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (guardando) return;
    if (Object.keys(errs).length) {
      marcarErrores(form, errs);
      const campo = form.elements[Object.keys(errs)[0]];
      const visible = campo && (campo.length && !campo.tagName ? campo[0] : campo).offsetParent !== null;
      if (!visible) toast(Object.values(errs)[0], { error: true });
    } else if (!cambios) toast("Todavía no hay cambios por guardar.");
    revisar();
  }, true);
  revisar();
  return { revisar, errores };
}

/** Interruptor accesible (checkbox con aspecto de switch). */
export const interruptor = ({ nombre = "", marcado = false, etiqueta, datos = "" }) =>
  `<label class="interruptor"><input type="checkbox" role="switch" ${nombre ? `name="${esc(nombre)}"` : ""} ${marcado ? "checked" : ""} aria-label="${esc(etiqueta)}" ${datos}><span class="pista" aria-hidden="true"></span></label>`;
