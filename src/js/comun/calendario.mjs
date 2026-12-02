// Calendario del cotizador: estilo del sitio, cómodo con el dedo (celdas de 44 px), accesible por teclado
// y lector de pantalla, en español, con la semana iniciando en lunes.
//
//   const cal = crearCalendario(contenedor, { reglas, seleccion, alElegir(iso) {} });
//   cal.actualizar(reglasNuevas)   // p. ej. cuando llegan las fechas no disponibles
//   cal.valor()                    // "AAAA-MM-DD" o null
//   cal.enfocar()
//
// Los días que no se pueden elegir llevan aria-disabled (no disabled) para que el teclado y el lector de
// pantalla puedan recorrerlos y escuchar el motivo.
import { MESES, DIAS_SEMANA, semanasDelMes, sumarDias, sumarMeses, partes, diaSemana, etiquetaLarga, motivoNoDisponible } from "./fechas.mjs";

const CORTOS = ["L", "M", "M", "J", "V", "S", "D"];
let contador = 0;

export function crearCalendario(contenedor, { reglas, seleccion = null, alElegir = () => {} }) {
  const id = `cal-${++contador}`;
  let estado = { reglas, seleccion };
  const inicial = partes(seleccion || reglas.minima || reglas.hoy);
  let anio = inicial.anio, mes = inicial.mes;
  let enfocada = seleccion || reglas.minima;

  contenedor.classList.add("cdc-calendario");
  contenedor.innerHTML = `
    <div class="cdc-cal-cabecera">
      <button type="button" class="cdc-cal-nav" data-cal="anterior" aria-label="Mes anterior"><span aria-hidden="true">‹</span></button>
      <h4 class="cdc-cal-mes" id="${id}-mes" aria-live="polite"></h4>
      <button type="button" class="cdc-cal-nav" data-cal="siguiente" aria-label="Mes siguiente"><span aria-hidden="true">›</span></button>
    </div>
    <table class="cdc-cal-tabla" role="grid" aria-labelledby="${id}-mes">
      <thead><tr>${CORTOS.map((c, i) => `<th scope="col" abbr="${DIAS_SEMANA[i]}"><span aria-hidden="true">${c}</span><span class="sr-only">${DIAS_SEMANA[i]}</span></th>`).join("")}</tr></thead>
      <tbody></tbody>
    </table>
    <p class="cdc-cal-ayuda" id="${id}-ayuda"></p>`;
  const titulo = contenedor.querySelector(".cdc-cal-mes");
  const cuerpo = contenedor.querySelector("tbody");
  const ayuda = contenedor.querySelector(".cdc-cal-ayuda");
  const btnAnterior = contenedor.querySelector('[data-cal="anterior"]');
  const btnSiguiente = contenedor.querySelector('[data-cal="siguiente"]');

  const limites = () => {
    const min = partes(estado.reglas.hoy);
    const max = partes(estado.reglas.maxima || sumarDias(estado.reglas.hoy, 180));
    return { min: [min.anio, min.mes], max: [max.anio, max.mes] };
  };
  const comparar = (a, b) => a[0] - b[0] || a[1] - b[1];

  function dibujar(enfocar = false) {
    const { min, max } = limites();
    if (comparar([anio, mes], min) < 0) [anio, mes] = min;
    if (comparar([anio, mes], max) > 0) [anio, mes] = max;
    titulo.textContent = `${MESES[mes][0].toUpperCase()}${MESES[mes].slice(1)} ${anio}`;
    btnAnterior.disabled = comparar([anio, mes], min) <= 0;
    btnSiguiente.disabled = comparar([anio, mes], max) >= 0;

    const semanas = semanasDelMes(anio, mes);
    const delMes = semanas.flat().filter(Boolean);
    if (!delMes.includes(enfocada)) {
      // foco en la selección, o el primer día disponible del mes, o el primero del mes
      enfocada = delMes.includes(estado.seleccion) ? estado.seleccion
        : delMes.find((d) => !motivoNoDisponible(d, estado.reglas)) || delMes[0];
    }
    cuerpo.innerHTML = semanas.map((semana) => `<tr>${semana.map((iso) => {
      if (!iso) return `<td role="presentation"></td>`;
      const motivo = motivoNoDisponible(iso, estado.reglas);
      const elegido = iso === estado.seleccion;
      const clases = ["cdc-cal-dia", motivo ? "no-disponible" : "", elegido ? "elegido" : "", iso === estado.reglas.hoy ? "hoy" : ""].filter(Boolean).join(" ");
      const etiqueta = `${etiquetaLarga(iso)}${elegido ? ", elegido" : ""}${motivo ? `, no disponible: ${motivo}` : ""}`;
      return `<td role="gridcell"${elegido ? ' aria-selected="true"' : ""}><button type="button" class="${clases}" data-fecha="${iso}" tabindex="${iso === enfocada ? 0 : -1}"${motivo ? ' aria-disabled="true"' : ""}${elegido ? ' aria-pressed="true"' : ""} aria-label="${etiqueta}">${partes(iso).dia}</button></td>`;
    }).join("")}</tr>`).join("");
    if (enfocar) { const b = cuerpo.querySelector(`[data-fecha="${enfocada}"]`); if (b) b.focus(); }
  }

  function mostrarAyuda(texto, tipo = "") {
    ayuda.textContent = texto || "";
    ayuda.className = `cdc-cal-ayuda${tipo ? " " + tipo : ""}`;
  }

  function elegir(iso) {
    const motivo = motivoNoDisponible(iso, estado.reglas);
    if (motivo) { mostrarAyuda(`El ${etiquetaLarga(iso)} no está disponible: ${motivo}.`, "aviso"); return; }
    estado.seleccion = iso;
    enfocada = iso;
    mostrarAyuda(`Elegiste el ${etiquetaLarga(iso)}.`);
    dibujar(true);
    alElegir(iso);
  }

  function moverFoco(nuevo) {
    const { min, max } = limites();
    const p = partes(nuevo);
    if (comparar([p.anio, p.mes], min) < 0 || comparar([p.anio, p.mes], max) > 0) return;
    enfocada = nuevo;
    if (p.anio !== anio || p.mes !== mes) { anio = p.anio; mes = p.mes; }
    dibujar(true);
  }

  contenedor.addEventListener("click", (e) => {
    const nav = e.target.closest("[data-cal]");
    if (nav) {
      [anio, mes] = sumarMeses(anio, mes, nav.dataset.cal === "anterior" ? -1 : 1);
      enfocada = null;
      dibujar();
      return;
    }
    const dia = e.target.closest("[data-fecha]");
    if (dia) elegir(dia.dataset.fecha);
  });

  contenedor.addEventListener("keydown", (e) => {
    const dia = e.target.closest("[data-fecha]");
    if (!dia) return;
    const iso = dia.dataset.fecha;
    const mover = {
      ArrowLeft: () => sumarDias(iso, -1), ArrowRight: () => sumarDias(iso, 1),
      ArrowUp: () => sumarDias(iso, -7), ArrowDown: () => sumarDias(iso, 7),
      Home: () => sumarDias(iso, -diaSemana(iso)), End: () => sumarDias(iso, 6 - diaSemana(iso)),
      PageUp: () => { const [y, m] = sumarMeses(partes(iso).anio, partes(iso).mes, -1); return `${y}-${String(m + 1).padStart(2, "0")}-01`; },
      PageDown: () => { const [y, m] = sumarMeses(partes(iso).anio, partes(iso).mes, 1); return `${y}-${String(m + 1).padStart(2, "0")}-01`; },
    }[e.key];
    if (mover) { e.preventDefault(); moverFoco(mover()); }
  });

  dibujar();
  return {
    actualizar(reglasNuevas) {
      estado.reglas = reglasNuevas;
      // si la fecha elegida dejó de estar disponible, se quita la selección
      if (estado.seleccion && motivoNoDisponible(estado.seleccion, reglasNuevas)) {
        estado.seleccion = null;
        alElegir(null);
      }
      dibujar();
    },
    /** Selecciona una fecha sin mover el foco (p. ej. la primera disponible). */
    seleccionar(iso) {
      if (motivoNoDisponible(iso, estado.reglas)) return;
      estado.seleccion = iso;
      enfocada = iso;
      const p = partes(iso); anio = p.anio; mes = p.mes;
      dibujar();
      alElegir(iso);
    },
    valor: () => estado.seleccion,
    reglas: () => estado.reglas,
    enfocar() { const b = cuerpo.querySelector('[tabindex="0"]'); if (b) b.focus(); },
    mostrarAyuda,
  };
}
