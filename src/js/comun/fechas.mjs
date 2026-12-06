// Utilidades de fechas en formato ISO "AAAA-MM-DD" (sin horas, sin problemas de zona horaria).

export const DIAS_SEMANA = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
export const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Hoy en Cosamaloapan (hora del centro de México), sin importar la zona del teléfono. */
export function hoyMx(ahora = new Date()) {
  // formatToParts: el formato de .format() cambia entre navegadores; las partes no
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(ahora).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

const aUTC = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const aISO = (fecha) => fecha.toISOString().slice(0, 10);

export const sumarDias = (iso, n) => { const f = aUTC(iso); f.setUTCDate(f.getUTCDate() + n); return aISO(f); };
export const sumarMeses = (anio, mes, n) => { const f = new Date(Date.UTC(anio, mes + n, 1)); return [f.getUTCFullYear(), f.getUTCMonth()]; };
export const partes = (iso) => { const [y, m, d] = iso.split("-").map(Number); return { anio: y, mes: m - 1, dia: d }; };
/** 0 = lunes … 6 = domingo */
export const diaSemana = (iso) => (aUTC(iso).getUTCDay() + 6) % 7;

/** "lunes 7 de diciembre de 2026" */
export function etiquetaLarga(iso) {
  const { anio, mes, dia } = partes(iso);
  return `${DIAS_SEMANA[diaSemana(iso)]} ${dia} de ${MESES[mes]} de ${anio}`;
}

/** Semanas del mes (lunes a domingo); los huecos de otros meses son null. */
export function semanasDelMes(anio, mes) {
  const primero = aISO(new Date(Date.UTC(anio, mes, 1)));
  const diasEnMes = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  const celdas = Array(diaSemana(primero)).fill(null);
  for (let d = 1; d <= diasEnMes; d++) celdas.push(aISO(new Date(Date.UTC(anio, mes, d))));
  while (celdas.length % 7) celdas.push(null);
  const semanas = [];
  for (let i = 0; i < celdas.length; i += 7) semanas.push(celdas.slice(i, i + 7));
  return semanas;
}

/**
 * Motivo por el que una fecha no se puede elegir, o null si está disponible.
 * reglas: { minima, maxima, noDisponibles: Set, cerrado, cerradoHasta, horario? }
 * horario (de Ajustes): { lunes: {abre, cierra}, …, sabado: null } — un día sin horario no tiene servicio.
 */
export function motivoNoDisponible(iso, reglas) {
  if (reglas.cerrado && !reglas.cerradoHasta) return "por ahora no estamos tomando pedidos";
  if (reglas.cerrado && reglas.cerradoHasta && iso < reglas.cerradoHasta) return `regresamos el ${partes(reglas.cerradoHasta).dia} de ${MESES[partes(reglas.cerradoHasta).mes]}`;
  if (iso < reglas.minima) return iso < reglas.hoy ? "fecha pasada" : `se necesitan ${reglas.anticipacion} días de anticipación`;
  if (reglas.maxima && iso > reglas.maxima) return "todavía no abrimos la agenda para esa fecha";
  if (reglas.horario && !abreEseDia(iso, reglas.horario)) { const d = DIAS_SEMANA[diaSemana(iso)]; return `no abrimos los ${d.endsWith("s") ? d : d + "s"}`; }
  if (reglas.noDisponibles.has(iso)) return "no tenemos disponibilidad ese día";
  return null;
}

const CLAVES_DIA = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"];
/** ¿Hay servicio ese día según el horario? (mismas reglas que horario_del_dia/franjas_del_dia en SQL) */
export function abreEseDia(iso, horario) {
  const h = horario && horario[CLAVES_DIA[diaSemana(iso)]];
  return !!(h && typeof h === "object" && /^\d{2}:\d{2}/.test(h.abre || "") && /^\d{2}:\d{2}/.test(h.cierra || "") && h.abre < h.cierra);
}
