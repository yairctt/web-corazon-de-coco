// Editor de listas sencillas del formulario de producto: presentaciones (nombre + precio) y sabores (texto).
// Agregar, quitar y subir/bajar con botones de 44 px. El valor va como JSON en un input oculto (name = nombre),
// así el borrador del teléfono y el botón «Guardar» lo ven como cualquier otro campo.
import { esc } from "./ui.js";

/**
 * HTML del editor.
 * campos: [{ clave, etiqueta, tipo: "texto" | "precio", max }]
 */
export function editorLista({ nombre, etiqueta, ayuda, agregar, campos, valores = [] }) {
  return `
    <div class="campo editor-lista" data-editor="${esc(nombre)}" data-campos="${esc(JSON.stringify(campos))}">
      <span class="etiqueta">${esc(etiqueta)}</span>
      <ul class="editor-filas"></ul>
      <button type="button" class="btn secundario chico" data-editor-accion="agregar"><i class="fa fa-plus"></i> ${esc(agregar)}</button>
      ${ayuda ? `<span class="ayuda">${esc(ayuda)}</span>` : ""}
      <input type="hidden" name="${esc(nombre)}" value="${esc(JSON.stringify(valores))}">
    </div>`;
}

/** Conecta todos los editores del formulario. */
export function activarEditores(form) {
  for (const caja of form.querySelectorAll("[data-editor]")) activar(form, caja);
}

function activar(form, caja) {
  const oculto = caja.querySelector('input[type="hidden"]');
  const campos = JSON.parse(caja.dataset.campos);
  const lista = caja.querySelector(".editor-filas");
  const simple = campos.length === 1; // sabores: la fila es el texto
  const leer = () => { try { const v = JSON.parse(oculto.value || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
  const escribir = (v) => {
    oculto.value = JSON.stringify(v);
    oculto.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const valorDe = (fila, c) => (simple ? fila : fila[c.clave]) ?? "";

  const pintar = () => {
    const filas = leer();
    lista.innerHTML = filas.map((fila, i) => `
      <li class="editor-fila" data-i="${i}">
        ${campos.map((c) => c.tipo === "precio"
          ? `<span class="con-prefijo editor-precio"><span>$</span><input class="entrada" data-clave="${esc(c.clave)}" type="number" min="0" step="1" inputmode="decimal" aria-label="${esc(c.etiqueta)} ${i + 1}" value="${esc(valorDe(fila, c))}"></span>`
          : `<input class="entrada" data-clave="${esc(c.clave)}" maxlength="${c.max || 60}" placeholder="${esc(c.placeholder || "")}" aria-label="${esc(c.etiqueta)} ${i + 1}" value="${esc(valorDe(fila, c))}">`).join("")}
        <span class="editor-botones">
          <button type="button" class="btn-icono" data-editor-accion="subir" aria-label="Subir" ${i === 0 ? 'aria-disabled="true"' : ""}><i class="fa fa-arrow-up"></i></button>
          <button type="button" class="btn-icono" data-editor-accion="bajar" aria-label="Bajar" ${i === filas.length - 1 ? 'aria-disabled="true"' : ""}><i class="fa fa-arrow-down"></i></button>
          <button type="button" class="btn-icono" data-editor-accion="quitar" aria-label="Quitar"><i class="fa fa-times"></i></button>
        </span>
      </li>`).join("");
  };

  lista.addEventListener("input", (e) => {
    const input = e.target.closest("[data-clave]");
    if (!input) return;
    e.stopPropagation(); // el borrador ve el cambio por el input oculto
    const i = Number(input.closest("[data-i]").dataset.i);
    const filas = leer();
    if (simple) filas[i] = input.value;
    else filas[i] = { ...filas[i], [input.dataset.clave]: input.value };
    escribir(filas);
  });
  lista.addEventListener("change", (e) => { if (e.target.closest("[data-clave]")) e.stopPropagation(); });

  caja.addEventListener("click", (e) => {
    const b = e.target.closest("[data-editor-accion]");
    if (!b || b.getAttribute("aria-disabled") === "true") return;
    const filas = leer();
    const accion = b.dataset.editorAccion;
    const i = b.closest("[data-i]") ? Number(b.closest("[data-i]").dataset.i) : -1;
    let enfocar = null;
    if (accion === "agregar") {
      filas.push(simple ? "" : Object.fromEntries(campos.map((c) => [c.clave, ""])));
      enfocar = [filas.length - 1, null];
    } else if (accion === "quitar") {
      filas.splice(i, 1);
    } else {
      const j = accion === "subir" ? i - 1 : i + 1;
      if (j < 0 || j >= filas.length) return;
      [filas[i], filas[j]] = [filas[j], filas[i]];
      enfocar = [j, accion];
    }
    escribir(filas);
    pintar();
    if (enfocar) {
      const fila = lista.querySelector(`[data-i="${enfocar[0]}"]`);
      const el = enfocar[1] ? fila.querySelector(`[data-editor-accion="${enfocar[1]}"]:not([aria-disabled])`) || fila.querySelector("input") : fila.querySelector("input");
      if (el) el.focus();
    } else if (accion === "quitar") {
      (lista.querySelector(`[data-i="${Math.min(i, filas.length - 1)}"] input`) || caja.querySelector('[data-editor-accion="agregar"]')).focus();
    }
  });

  form.addEventListener("borrador-restaurado", pintar);
  pintar();
}

/** Lee el JSON de un editor del formulario (lista o []). */
export function leerEditor(valor) {
  try { const v = JSON.parse(valor || "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}
