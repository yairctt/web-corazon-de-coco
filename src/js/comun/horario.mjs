// Formato del horario de atención (lo usan el build y el script en vivo del sitio).
// horario = { lunes: {abre:"08:00", cierra:"20:00"}, …, sabado: null, domingo: {…} }  (null = no se muestra)

const DIAS = [
  ["lunes", "Lun"], ["martes", "Mar"], ["miercoles", "Mié"], ["jueves", "Jue"],
  ["viernes", "Vie"], ["sabado", "Sáb"], ["domingo", "Dom"],
];

const SCHEMA = { lunes: "Mo", martes: "Tu", miercoles: "We", jueves: "Th", viernes: "Fr", sabado: "Sa", domingo: "Su" };

/**
 * openingHours de schema.org (JSON-LD del negocio): días seguidos con el mismo horario se agrupan.
 * { lunes…viernes: 08:00-20:00, sabado: null, domingo: 16:00-20:00 } -> ["Mo-Fr 08:00-20:00", "Su 16:00-20:00"]
 */
export function openingHours(horario) {
  const grupos = [];
  DIAS.forEach(([clave], i) => {
    const h = horario && horario[clave];
    const rango = h && h.abre && h.cierra ? `${h.abre}-${h.cierra}` : null;
    const ultimo = grupos[grupos.length - 1];
    if (rango && ultimo && ultimo.rango === rango && ultimo.fin === i - 1) { ultimo.fin = i; return; }
    if (rango) grupos.push({ rango, inicio: i, fin: i });
  });
  const codigo = (i) => SCHEMA[DIAS[i][0]];
  return grupos.map((g) => `${g.inicio === g.fin ? codigo(g.inicio) : `${codigo(g.inicio)}-${codigo(g.fin)}`} ${g.rango}`);
}

/** "08:00" -> "8:00 AM", "16:00" -> "4:00 PM" */
export function hora12(hhmm) {
  const [h, m] = String(hhmm).split(":").map(Number);
  const sufijo = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m || 0).padStart(2, "0")} ${sufijo}`;
}

/** Agrupa días seguidos con el mismo horario: ["Lun - Vie: 8:00 AM - 8:00 PM", "Dom: 4:00 PM - 8:00 PM"] */
export function lineasHorario(horario) {
  const lineas = [];
  let grupo = null;
  for (const [clave, corto] of DIAS) {
    const h = horario && horario[clave];
    const texto = h && h.abre && h.cierra ? `${hora12(h.abre)} - ${hora12(h.cierra)}` : null;
    if (texto && grupo && grupo.texto === texto && grupo.fin === DIAS.findIndex((d) => d[0] === clave) - 1) {
      grupo.fin++;
      grupo.hasta = corto;
    } else {
      if (grupo) lineas.push(grupo);
      grupo = texto ? { texto, desde: corto, hasta: corto, fin: DIAS.findIndex((d) => d[0] === clave) } : null;
    }
  }
  if (grupo) lineas.push(grupo);
  return lineas.map((g) => `${g.desde === g.hasta ? g.desde : `${g.desde} - ${g.hasta}`}: ${g.texto}`);
}
