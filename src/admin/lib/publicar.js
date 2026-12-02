// Publicar el catálogo: las páginas de productos son estáticas, así que después de cambiarlas hay que
// volver a generar el sitio. El panel espera 60 s sin más cambios (o la dueña toca "Publicar ahora")
// y pide la publicación a /api/publicar, que verifica la sesión y llama al Deploy Hook de Vercel.
// Rebanadas, promociones y ajustes NO necesitan publicarse: el sitio los lee en vivo.
import { sb } from "./sb.js";
import { esc } from "./ui.js";

const CLAVE = "cdc-panel-publicar";
const ESPERA_MS = 60_000;   // sin cambios durante este tiempo -> se publica solo
const DURACION_MS = 75_000; // tiempo estimado hasta que Vercel termina (~1 min)

const leer = () => { try { return JSON.parse(localStorage.getItem(CLAVE)) || {}; } catch { return {}; } };
const guardar = (e) => { try { localStorage.setItem(CLAVE, JSON.stringify(e)); } catch { /* nada */ } };

let temporizador = null;
let tic = null;
const oyentes = new Set();
const avisar = () => oyentes.forEach((fn) => fn(estado()));

/** Estado actual: { fase: "nada" | "pendiente" | "publicando" | "listo" | "error", ... } */
export function estado() {
  const e = leer();
  const ahora = Date.now();
  if (e.publicandoDesde && ahora - e.publicandoDesde < DURACION_MS) {
    return { fase: "publicando", restante: Math.ceil((DURACION_MS - (ahora - e.publicandoDesde)) / 1000), pendiente: !!e.pendienteDesde };
  }
  if (e.pendienteDesde) return { fase: e.error ? "error" : "pendiente", error: e.error, restante: Math.max(0, Math.ceil((e.pendienteDesde + ESPERA_MS - ahora) / 1000)) };
  if (e.publicandoDesde && ahora - e.publicandoDesde < DURACION_MS + 10 * 60_000) return { fase: "listo" };
  return { fase: "nada" };
}

function programar() {
  clearTimeout(temporizador);
  const e = leer();
  if (!e.pendienteDesde) return;
  const falta = e.pendienteDesde + ESPERA_MS - Date.now();
  const enCurso = e.publicandoDesde && Date.now() - e.publicandoDesde < DURACION_MS;
  // Si ya hay una publicación en curso, se espera a que termine para no encimarlas
  const espera = Math.max(falta, enCurso ? e.publicandoDesde + DURACION_MS - Date.now() : 0, 0);
  temporizador = setTimeout(() => { if (!leer().error) publicarAhora(); }, espera);
}

/** Llamar cada vez que se guarda algo del catálogo (productos o categorías). */
export function marcarCambio() {
  const e = leer();
  e.pendienteDesde = Date.now(); // cada cambio reinicia la espera (debounce)
  delete e.error;
  guardar(e);
  programar();
  avisar();
}

export async function publicarAhora() {
  clearTimeout(temporizador);
  const e = leer();
  delete e.error;
  guardar(e);
  try {
    const { data } = await sb.auth.getSession();
    const token = data.session && data.session.access_token;
    const res = await fetch("/api/publicar", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 429) {
      // Ya hay una publicación reciente: se vuelve a intentar al terminar
      const n = leer(); n.pendienteDesde = Date.now(); guardar(n); programar(); avisar();
      return;
    }
    if (!res.ok) throw new Error(String(res.status));
    const n = leer();
    n.publicandoDesde = Date.now();
    delete n.pendienteDesde;
    guardar(n);
  } catch (err) {
    const n = leer();
    n.pendienteDesde = n.pendienteDesde || Date.now();
    n.error = navigator.onLine ? "No se pudo publicar." : "Sin conexión.";
    guardar(n);
  }
  avisar();
}

/** Barra de estado para las pantallas del catálogo. Devuelve una función para quitarla. */
export function montarBarra(contenedor) {
  const pintar = (s) => {
    let html = "";
    if (s.fase === "pendiente") html = `<div class="publicar" role="status"><i class="fa fa-clock-o"></i><span class="texto-publicar">Cambios sin publicar. Se publican solos en ${s.restante} s.</span><button type="button" class="btn chico" data-accion="publicar">Publicar ahora</button></div>`;
    else if (s.fase === "error") html = `<div class="publicar error" role="alert"><i class="fa fa-exclamation-circle"></i><span class="texto-publicar">${esc(s.error)} Tus cambios están guardados.</span><button type="button" class="btn chico" data-accion="publicar">Intentar de nuevo</button></div>`;
    else if (s.fase === "publicando") html = `<div class="publicar publicando" role="status"><i class="fa fa-refresh girando"></i><span class="texto-publicar">Publicando… listo en ~${s.restante > 60 ? "1 min" : s.restante + " s"}.${s.pendiente ? " Después se publican tus últimos cambios." : ""}</span></div>`;
    else if (s.fase === "listo") html = `<div class="publicar listo" role="status"><i class="fa fa-check-circle"></i><span class="texto-publicar">Listo: el catálogo del sitio ya está actualizado.</span></div>`;
    if (contenedor.innerHTML !== html) contenedor.innerHTML = html;
  };
  const clic = (e) => { if (e.target.closest('[data-accion="publicar"]')) publicarAhora(); };
  contenedor.addEventListener("click", clic);
  oyentes.add(pintar);
  pintar(estado());
  clearInterval(tic);
  tic = setInterval(() => pintar(estado()), 1000);
  return () => { oyentes.delete(pintar); contenedor.removeEventListener("click", clic); clearInterval(tic); };
}

// Al abrir el panel, retoma una publicación pendiente (p. ej. si se cerró la app antes de los 60 s)
export function retomar() { programar(); }
