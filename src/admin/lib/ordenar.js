// Reordenar listas SOLO de forma explícita: "Cambiar orden" → mover (arrastrar o botones ↑/↓) → "Guardar orden".
// Fuera de ese modo no hay arrastre, ni teclas que muevan filas, ni guardados automáticos.
// (Antes cada movimiento se guardaba solo: un dedo sobre ≡ al desplazar la lista o una flecha del teclado
// podían cambiar el orden sin querer.)
import Sortable from "sortablejs";
import { sb, q } from "./sb.js";
import { toast, esc } from "./ui.js";
import { registrarPendiente } from "./borradores.js";

/** Controles de una fila; solo se ven en el modo "Cambiar orden". */
export const asa = (nombre) => `
  <span class="controles-orden">
    <span class="asa" aria-hidden="true"><i class="fa fa-bars"></i></span>
    <button type="button" class="btn-icono mover" data-mover="-1" aria-label="Subir ${esc(nombre)}"><i class="fa fa-arrow-up"></i></button>
    <button type="button" class="btn-icono mover" data-mover="1" aria-label="Bajar ${esc(nombre)}"><i class="fa fa-arrow-down"></i></button>
  </span>`;

/**
 * Agrega el botón "Cambiar orden" antes de la lista (una <ul> con filas data-id y data-orden).
 * tabla: tabla de Supabase. alCambiar(): después de guardar (p. ej. publicar el catálogo).
 * Devuelve una función para desmontar (al cambiar de pantalla no se guarda nada).
 */
export function activarOrden(lista, { tabla, alCambiar }) {
  const barra = document.createElement("div");
  barra.className = "barra-orden";
  lista.before(barra);
  let sortable = null;
  let original = [];
  let guardando = false;
  const filas = () => [...lista.children].filter((li) => li.dataset.id);
  const cambio = () => !!sortable && filas().map((li) => li.dataset.id).join() !== original.join();
  // "Guardar orden" solo se activa cuando el orden cambió; salir con cambios pregunta antes (app.js)
  const revisarBoton = () => {
    const b = barra.querySelector('[data-orden="guardar"]');
    if (!b) return;
    if (cambio()) b.removeAttribute("aria-disabled"); else b.setAttribute("aria-disabled", "true");
  };
  const quitarPendiente = registrarPendiente(cambio);
  const vivo = document.createElement("p");
  vivo.className = "sr-only";
  vivo.setAttribute("aria-live", "polite");
  barra.after(vivo);

  const pintarBarra = (ordenando) => {
    barra.innerHTML = ordenando
      ? `<p class="nota">Arrastra las filas o usa las flechas. Nada cambia en el sitio hasta que toques “Guardar orden”.</p>
         <div class="botones"><button type="button" class="btn secundario chico" data-orden="cancelar">Cancelar</button>
         <button type="button" class="btn chico" data-orden="guardar"><i class="fa fa-check"></i> Guardar orden</button></div>`
      : `<button type="button" class="btn secundario chico" data-orden="iniciar"><i class="fa fa-sort"></i> Cambiar orden</button>`;
  };

  const iniciar = () => {
    original = filas().map((li) => li.dataset.id);
    lista.classList.add("ordenando");
    // En este modo las filas no abren el formulario (un toque no debe sacarte de la pantalla)
    lista.querySelectorAll("a").forEach((a) => { a.dataset.href = a.getAttribute("href"); a.removeAttribute("href"); a.setAttribute("tabindex", "-1"); });
    sortable = Sortable.create(lista, {
      animation: 150, ghostClass: "fantasma", chosenClass: "arrastrando",
      delay: 150, delayOnTouchOnly: true, touchStartThreshold: 6, // distingue arrastrar de desplazar la pantalla
      filter: ".mover", preventOnFilter: false,
      onEnd: revisarBoton,
    });
    pintarBarra(true);
    revisarBoton();
    barra.querySelector('[data-orden="guardar"]').focus();
  };

  const terminar = () => {
    if (sortable) { sortable.destroy(); sortable = null; }
    lista.classList.remove("ordenando");
    lista.querySelectorAll("a[data-href]").forEach((a) => { a.setAttribute("href", a.dataset.href); a.removeAttribute("tabindex"); delete a.dataset.href; });
    pintarBarra(false);
  };

  const restaurar = () => {
    const porId = new Map(filas().map((li) => [li.dataset.id, li]));
    original.forEach((id) => lista.appendChild(porId.get(id)));
  };

  const guardar = async (boton) => {
    if (guardando) return;
    const actual = filas();
    // Se reparten los mismos valores de "orden" que ya existían: así solo se escriben las filas que se movieron.
    // Si había valores repetidos, se renumera 10, 20, 30…
    const valores = actual.map((li) => Number(li.dataset.orden)).sort((a, b) => a - b);
    const repetidos = new Set(valores).size !== valores.length;
    const cambios = [];
    actual.forEach((li, i) => {
      const nuevo = repetidos ? (i + 1) * 10 : valores[i];
      if (Number(li.dataset.orden) !== nuevo) cambios.push({ id: li.dataset.id, orden: nuevo, li });
    });
    if (actual.map((li) => li.dataset.id).join() === original.join() || !cambios.length) { terminar(); toast("El orden no cambió"); return; }
    guardando = true;
    boton.disabled = true;
    boton.setAttribute("aria-busy", "true");
    try {
      // Uno por uno (no en paralelo): si algo falla, se sabe exactamente qué quedó guardado
      for (const c of cambios) {
        await q(() => sb.from(tabla).update({ orden: c.orden }).eq("id", c.id));
        c.li.dataset.orden = c.orden;
      }
      terminar();
      toast("Orden guardado");
      alCambiar && alCambiar();
    } catch (e) {
      toast(`${e.message} El orden no se guardó completo: vuelve a tocar “Guardar orden”.`, { error: true });
      boton.disabled = false;
    } finally {
      boton.removeAttribute("aria-busy");
      guardando = false;
    }
  };

  const clic = async (e) => {
    const b = e.target.closest("[data-orden]");
    if (b && b.dataset.orden === "iniciar") iniciar();
    if (b && b.dataset.orden === "cancelar") { restaurar(); terminar(); }
    if (b && b.dataset.orden === "guardar") guardar(b);
  };
  const mover = (e) => {
    const b = e.target.closest("[data-mover]");
    if (!b || !lista.classList.contains("ordenando")) return;
    const li = b.closest("li");
    const otro = b.dataset.mover === "-1" ? li.previousElementSibling : li.nextElementSibling;
    if (!otro) return;
    if (b.dataset.mover === "-1") otro.before(li); else otro.after(li);
    b.focus();
    revisarBoton();
    const pos = filas().indexOf(li) + 1;
    vivo.textContent = `Posición ${pos} de ${filas().length}`;
  };
  barra.addEventListener("click", clic);
  lista.addEventListener("click", mover);
  pintarBarra(false);

  return () => {
    // Al salir con cambios sin guardar, se descartan (nunca se guardan solos)
    if (sortable) sortable.destroy();
    quitarPendiente();
    barra.removeEventListener("click", clic);
    lista.removeEventListener("click", mover);
  };
}

