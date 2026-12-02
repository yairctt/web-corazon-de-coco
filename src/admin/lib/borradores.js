// Borradores: lo que se escribe en un formulario se guarda en el teléfono mientras se escribe.
// Si la sesión vence, se cierra la app o se va la señal, al volver a abrir el formulario se recupera.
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

/**
 * Vincula un formulario con su borrador. Devuelve { limpiar, sucio } para llamar al guardar con éxito.
 * Si hay un borrador distinto de lo guardado, se restaura y se avisa con opción de descartarlo.
 */
export function vincularBorrador(form, clave) {
  const original = capturar(form);
  const previo = leer(clave);
  let sucio = false;
  if (previo && JSON.stringify(previo.v) !== JSON.stringify(original)) {
    aplicar(form, previo.v);
    sucio = true;
    const aviso = document.createElement("div");
    aviso.className = "aviso ambar";
    aviso.setAttribute("role", "status");
    aviso.innerHTML = `<i class="fa fa-history"></i><span>Recuperamos lo que estabas escribiendo y no se había guardado. <button type="button" class="btn-texto">Descartar</button></span>`;
    aviso.querySelector("button").addEventListener("click", () => {
      aplicar(form, original);
      borrarBorrador(clave);
      sucio = false;
      aviso.remove();
    });
    form.prepend(aviso);
  }
  let t;
  const alCambiar = () => {
    sucio = true;
    clearTimeout(t);
    t = setTimeout(() => guardar(clave, { v: capturar(form), en: Date.now() }), 300);
  };
  form.addEventListener("input", alCambiar);
  form.addEventListener("change", alCambiar);
  const antesDeSalir = (e) => { if (sucio) { e.preventDefault(); e.returnValue = ""; } };
  window.addEventListener("beforeunload", antesDeSalir);
  return {
    get sucio() { return sucio; },
    /** Llamar después de guardar con éxito. */
    limpiar() { clearTimeout(t); borrarBorrador(clave); sucio = false; },
    /** Guarda ya (p. ej. un cambio hecho por código, como una foto nueva). */
    marcar() { alCambiar(); },
    soltar() { clearTimeout(t); window.removeEventListener("beforeunload", antesDeSalir); },
  };
}
