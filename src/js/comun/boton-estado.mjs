// Botones de enviar/continuar del sitio según el estado del formulario.
// - Desactivado con aria-disabled (no disabled): se puede tocar y entonces el formulario enfoca el primer campo
//   pendiente; debajo, "Completa: …" con lo que falta.
// - Mientras envía: spinner, aria-busy y disabled (sin doble envío).

/** Lista sin repetidos de lo que falta: errores { campo: mensaje } -> ["tu nombre", "tu WhatsApp"]. */
export function faltanDe(errores, nombres) {
  return [...new Set(Object.keys(errores).map((c) => nombres[c] || "los datos marcados"))];
}

/** "a", "a y b", "a, b y c" */
const enLista = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} y ${xs[xs.length - 1]}`);

/** Activa o desactiva el botón y escribe "Completa: …" en `nota` (se oculta cuando no falta nada). */
export function pintarPendientes(boton, nota, faltan) {
  const listo = !faltan.length;
  if (listo) boton.removeAttribute("aria-disabled"); else boton.setAttribute("aria-disabled", "true");
  if (!nota) return;
  const texto = listo ? "" : `Completa: ${enLista(faltan)}.`;
  if (nota.textContent !== texto) nota.textContent = texto;
  nota.hidden = listo;
}

/**
 * Pone el botón en "enviando" (spinner + texto) y devuelve soltar(): lo regresa como estaba.
 * soltar.texto("Subiendo tu foto…") cambia el texto mientras sigue ocupado.
 */
export function ocupar(boton, texto) {
  const antes = boton.innerHTML;
  const pintar = (t) => { boton.innerHTML = `<span class="cdc-spinner" aria-hidden="true"></span><span>${t}</span>`; };
  boton.disabled = true;
  boton.setAttribute("aria-busy", "true");
  pintar(texto);
  const soltar = () => {
    boton.disabled = false;
    boton.removeAttribute("aria-busy");
    boton.innerHTML = antes;
  };
  soltar.texto = pintar;
  return soltar;
}
