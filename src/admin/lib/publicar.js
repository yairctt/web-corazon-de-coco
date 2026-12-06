// Publicar el catálogo: las páginas de productos son estáticas, así que después de cambiarlas hay que
// volver a generar el sitio. La publicación es MANUAL: al guardar algo del catálogo aparece la barra
// "Tienes cambios sin publicar" y la dueña decide cuándo tocar "Publicar cambios".
// Rebanadas, promociones y ajustes NO necesitan publicarse: el sitio los lee en vivo.
//
// Confirmación real (sin claves de Vercel en el navegador): cada build escribe /version.json con un uuid nuevo.
// Antes de publicar se lee la versión; después del 202 de /api/publicar se consulta cada 6 s (solo con la
// pestaña a la vista) hasta que cambie. Solo entonces se dice "Publicado en el sitio". Si en 4 min no cambia,
// se avisa que sigue tardando (nunca un "listo" falso). El estado vive en localStorage y se retoma al abrir el panel.
// En local (npm run dev) /api/publicar reconstruye dist/ y el flujo es el mismo. En la vista previa de Vercel no se
// publica: responde 200 { estado: "vista-previa" } y la barra lo dice como aviso (no como error).
import { sb } from "./sb.js";
import { esc, toast } from "./ui.js";

const CLAVE = "cdc-panel-publicar";
const CADA_MS = 6_000;            // consulta de /version.json mientras se publica
const CADA_TARDE_MS = 30_000;     // ... y cuando ya tardó más de lo normal
const LIMITE_MS = 4 * 60_000;     // sin cambio de versión en este tiempo -> "Sigue tardando"
const DEJAR_DE_REVISAR_MS = 30 * 60_000;
const LISTO_VISIBLE_MS = 10 * 60_000;

// Estado guardado: { pendiente, fase: "publicando"|"listo"|"vista-previa"|"error", desde, versionAntes, listoEn, error, esperaHasta }
const leer = () => {
  let e;
  try { e = JSON.parse(localStorage.getItem(CLAVE)) || {}; } catch { e = {}; }
  if (e.pendienteDesde) { e = { pendiente: true }; } // formato anterior (publicación automática)
  return e;
};
const guardar = (e) => { try { localStorage.setItem(CLAVE, JSON.stringify(e)); } catch { /* nada */ } };
const cambiar = (fn) => { const e = leer(); fn(e); guardar(e); avisar(); return e; };

let enviando = false;
let temporizador = null;
let ultimaRevision = 0;
const oyentes = new Set();
const avisar = () => { const s = estado(); oyentes.forEach((fn) => fn(s)); };

/** Estado para pintar: { fase: "nada"|"pendiente"|"enviando"|"espera"|"publicando"|"tarde"|"listo"|"vista-previa"|"error", ... } */
export function estado() {
  const e = leer();
  const ahora = Date.now();
  if (enviando) return { fase: "enviando", pendiente: !!e.pendiente };
  if (e.fase === "publicando") return { fase: ahora - e.desde < LIMITE_MS ? "publicando" : "tarde", pendiente: !!e.pendiente };
  if (e.fase === "error") return { fase: "error", error: e.error, pendiente: true };
  if (e.esperaHasta && e.esperaHasta > ahora) return { fase: "espera", restante: Math.ceil((e.esperaHasta - ahora) / 1000) };
  if (e.pendiente) return { fase: "pendiente" };
  if ((e.fase === "listo" || e.fase === "vista-previa") && ahora - e.listoEn < LISTO_VISIBLE_MS) return { fase: e.fase };
  return { fase: "nada" };
}

/** Versión publicada del sitio (uuid de /version.json) o null si no se pudo leer. */
async function versionDelSitio() {
  try {
    const r = await fetch(`/version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return null;
    const v = (await r.json()).version;
    return typeof v === "string" && v ? v : null;
  } catch { return null; }
}

// ----------------------------------------------------------------------------- Revisión periódica
async function revisar() {
  const e = leer();
  if (e.fase !== "publicando") { detener(); return; }
  ultimaRevision = Date.now();
  const v = await versionDelSitio();
  const n = leer();
  if (n.fase !== "publicando" || n.desde !== e.desde || !v) return;
  if (!n.versionAntes) { n.versionAntes = v; guardar(n); return; } // no se pudo leer antes: esta es la de referencia
  if (v !== n.versionAntes) {
    cambiar((x) => { x.fase = "listo"; x.listoEn = Date.now(); delete x.desde; delete x.versionAntes; });
    detener();
    toast(leer().pendiente ? "Publicado. Tienes cambios más nuevos sin publicar." : "Publicado en el sitio.");
    return;
  }
  if (Date.now() - n.desde > DEJAR_DE_REVISAR_MS) detener();
}

function tic() {
  const e = leer();
  if (e.fase !== "publicando") { detener(); avisar(); return; }
  avisar(); // "Publicando…" -> "Sigue tardando" al pasar los 4 min
  if (document.visibilityState !== "visible") return;
  const cada = Date.now() - e.desde < LIMITE_MS ? CADA_MS : CADA_TARDE_MS;
  if (Date.now() - ultimaRevision >= cada) revisar();
}

function vigilar() {
  if (temporizador) return;
  temporizador = setInterval(tic, 1000);
  document.addEventListener("visibilitychange", alVolver);
}
function detener() {
  clearInterval(temporizador);
  temporizador = null;
  document.removeEventListener("visibilitychange", alVolver);
}
function alVolver() { if (document.visibilityState === "visible") revisar(); }

// ----------------------------------------------------------------------------- Acciones
/** Llamar cada vez que se guarda algo del catálogo (productos, categorías u orden). */
export function marcarCambio() {
  cambiar((e) => { e.pendiente = true; if (e.fase === "error" || e.fase === "listo" || e.fase === "vista-previa") delete e.fase; delete e.error; });
}

export async function publicarAhora() {
  if (enviando) return;
  const s = estado();
  if (s.fase === "publicando" || s.fase === "espera") return;
  enviando = true;
  avisar();
  let resultado;
  try {
    const versionAntes = await versionDelSitio();
    const { data } = await sb.auth.getSession();
    const token = data.session && data.session.access_token;
    const res = await fetch("/api/publicar", { method: "POST", headers: { Authorization: `Bearer ${token || ""}` } });
    const cuerpo = await res.json().catch(() => ({}));
    if (res.status === 202) resultado = { ok: true, versionAntes };
    else if (res.status === 200 && cuerpo.estado === "vista-previa") resultado = { vistaPrevia: true };
    else if (res.status === 429) resultado = { espera: Math.max(1, Number(cuerpo.espera) || 60) };
    else if (res.status === 401) resultado = { error: "Tu sesión venció. Vuelve a entrar y publica de nuevo." };
    else if (res.status === 500 && cuerpo.error === "Falta configurar la publicación") resultado = { error: "La publicación no está configurada todavía. Avisa a quien te ayuda con la página." };
    else resultado = { error: "No se pudo publicar." };
  } catch {
    resultado = { error: navigator.onLine ? "No se pudo publicar." : "Sin conexión." };
  }
  enviando = false;
  cambiar((e) => {
    delete e.error; delete e.esperaHasta;
    if (resultado.ok) {
      Object.assign(e, { fase: "publicando", desde: Date.now(), versionAntes: resultado.versionAntes, pendiente: false });
    } else if (resultado.vistaPrevia) {
      Object.assign(e, { fase: "vista-previa", listoEn: Date.now(), pendiente: false });
      delete e.desde; delete e.versionAntes;
    } else if (resultado.espera) {
      e.esperaHasta = Date.now() + resultado.espera * 1000;
      if (e.fase === "error") delete e.fase;
    } else {
      Object.assign(e, { fase: "error", error: resultado.error, pendiente: true });
      delete e.desde; delete e.versionAntes;
    }
  });
  if (resultado.ok) { ultimaRevision = Date.now(); vigilar(); }
}

// ----------------------------------------------------------------------------- Barra
function html(s) {
  const boton = (texto, apagado = false) =>
    `<button type="button" class="btn chico" data-accion="publicar"${apagado ? ' aria-disabled="true"' : ""}>${esc(texto)}</button>`;
  switch (s.fase) {
    case "pendiente":
      return `<div class="publicar" role="status"><i class="fa fa-clock-o"></i><span class="texto-publicar">Tienes cambios sin publicar en el catálogo</span>${boton("Publicar cambios")}</div>`;
    case "enviando":
    case "publicando":
      return `<div class="publicar publicando" role="status"><i class="fa fa-refresh girando"></i><span class="texto-publicar">Publicando… (1–2 min)${s.pendiente ? " Tus cambios más nuevos quedan para la siguiente publicación." : ""}</span></div>`;
    case "tarde":
      return `<div class="publicar" role="status"><i class="fa fa-clock-o"></i><span class="texto-publicar">Sigue tardando. Revisa en unos minutos.</span>${boton("Reintentar")}</div>`;
    case "espera":
      return `<div class="publicar" role="status"><i class="fa fa-clock-o"></i><span class="texto-publicar">Hay una publicación en curso; espera ${s.restante} s</span>${boton("Publicar cambios", true)}</div>`;
    case "error":
      return `<div class="publicar error" role="alert"><i class="fa fa-exclamation-circle"></i><span class="texto-publicar">${esc(s.error)} Tus cambios están guardados.</span>${boton("Reintentar")}</div>`;
    case "vista-previa":
      return `<div class="publicar" role="status"><i class="fa fa-info-circle"></i><span class="texto-publicar">En la vista previa no se publica el sitio. Tus cambios están guardados.</span></div>`;
    case "listo":
      return `<div class="publicar listo" role="status"><i class="fa fa-check-circle"></i><span class="texto-publicar">Publicado en el sitio</span></div>`;
    default:
      return "";
  }
}

/** Barra fija (debajo de la cabecera) para las pantallas del catálogo. Devuelve una función para quitarla. */
export function montarBarra(contenedor) {
  contenedor.classList.add("barra-publicar");
  const cabecera = document.querySelector(".cabecera");
  if (cabecera) contenedor.style.top = `${cabecera.offsetHeight}px`;
  const pintar = (s) => {
    const h = html(s);
    if (contenedor.dataset.html !== h) { contenedor.innerHTML = h; contenedor.dataset.html = h; }
  };
  const clic = (e) => {
    const b = e.target.closest('[data-accion="publicar"]');
    if (b && b.getAttribute("aria-disabled") !== "true") publicarAhora();
  };
  contenedor.addEventListener("click", clic);
  oyentes.add(pintar);
  pintar(estado());
  const reloj = setInterval(() => pintar(estado()), 1000); // cuenta regresiva de "espera X s"
  return () => { oyentes.delete(pintar); contenedor.removeEventListener("click", clic); clearInterval(reloj); };
}

/** Al abrir el panel: retoma la revisión de una publicación que estaba en curso. */
export function retomar() {
  if (leer().fase === "publicando") { ultimaRevision = 0; vigilar(); }
}
