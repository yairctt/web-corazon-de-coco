// Reordenar listas arrastrando (SortableJS, cómodo con el dedo en iPhone) o con el teclado:
// el asa es un botón; con las flechas ↑/↓ mueve la fila.
import Sortable from "sortablejs";
import { sb, q } from "./sb.js";
import { toast, esc } from "./ui.js";

/** Botón-asa para cada fila. */
export const asa = (nombre) => `<button type="button" class="asa" aria-label="Mover ${esc(nombre)}. Arrastra o usa las flechas arriba y abajo."><i class="fa fa-bars"></i></button>`;

/**
 * Activa el reordenamiento en una <ul> cuyas filas tienen data-id y data-orden.
 * tabla: tabla de Supabase. alCambiar(): opcional, después de guardar.
 */
export function activarOrden(lista, { tabla, alCambiar }) {
  const guardar = async () => {
    const filas = [...lista.children].filter((li) => li.dataset.id);
    const cambios = [];
    filas.forEach((li, i) => {
      const nuevo = (i + 1) * 10;
      if (Number(li.dataset.orden) !== nuevo) cambios.push({ id: li.dataset.id, orden: nuevo, li });
    });
    if (!cambios.length) return;
    try {
      await Promise.all(cambios.map((c) => q(() => sb.from(tabla).update({ orden: c.orden }).eq("id", c.id))));
      cambios.forEach((c) => { c.li.dataset.orden = c.orden; });
      toast("Orden guardado");
      alCambiar && alCambiar();
    } catch (e) {
      toast(e.message, { error: true });
    }
  };
  const sortable = Sortable.create(lista, {
    handle: ".asa", animation: 150, ghostClass: "fantasma", chosenClass: "arrastrando",
    delay: 0, touchStartThreshold: 4, onEnd: (ev) => { if (ev.oldIndex !== ev.newIndex) guardar(); },
  });
  let pendiente;
  lista.addEventListener("keydown", (e) => {
    const b = e.target.closest(".asa");
    if (!b || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const li = b.closest("li");
    const otro = e.key === "ArrowUp" ? li.previousElementSibling : li.nextElementSibling;
    if (!otro) return;
    if (e.key === "ArrowUp") otro.before(li); else otro.after(li);
    b.focus();
    clearTimeout(pendiente);
    pendiente = setTimeout(guardar, 600); // varios toques seguidos se guardan juntos
  });
  return () => { clearTimeout(pendiente); sortable.destroy(); };
}
