/**
 * ==========================================================================
 * CORAZÓN DE COCO - PASTEL BUILDER INTERACTIVO
 * Cotizador y diseñador paso a paso sin precios fijos.
 * Envío de solicitud directa a WhatsApp para presupuesto a la medida.
 *
 * Diseño de referencia:
 *  - Del catálogo: /disenar?diseno=<categoria>/<slug> (botón "Pedir este diseño") o "Cargar este estilo".
 *    Nombre e imagen salen de /datos/disenos.json (lo genera el build); el servidor vuelve a validarlo.
 *  - Fotos del cliente: hasta 3, comprimidas aquí (máx. 1600 px, ~1 MB). Se suben al enviar el pedido
 *    (pedido.js -> /api/referencias), nunca antes.
 * ==========================================================================
 */
import { crearCalendario } from "./comun/calendario.mjs";
import { comprimirFoto } from "./comun/comprimir.mjs";
import { hoyMx, sumarDias, etiquetaLarga, motivoNoDisponible } from "./comun/fechas.mjs";
import { rest } from "./comun/supabase.mjs";
import { pintarPendientes, ocupar } from "./comun/boton-estado.mjs";
import { LIMITES, validarDedicatoria, validarCambios, contador } from "./comun/validacion.mjs";
import { BUILDER_TAMANOS, precioTamano } from "./comun/tamanos.mjs";
import { textoPrecioDesde, tituloFechaEvento } from "./comun/sitio.mjs";


// Estado actual de la configuración
let configPastel = {
  tamanoKey: "mediano",
  saborPan: "Vainilla humedecida en 3 leches",
  relleno: "Crema de avellanas / Chocolate",
  tematica: "Cumpleaños",
  dedicatoria: "",
  fechaEntrega: "",
  diseno: null,  // { ref: "pasteles/pastel-stitch", nombre, imagen, url } del catálogo
  fotos: [],     // [{ id, blob, tipo, url, listo: Promise }] fotos del cliente (ya comprimidas)
  cambios: ""
};
const MAX_FOTOS = 3;
const REF_VALIDA = /^[a-z0-9-]{1,80}\/[a-z0-9-]{1,120}$/;

function iniciarBuilder() {
  iniciarCalendario();
  vincularEventosBuilder();
  iniciarReferencias();
  actualizarResumenBuilder();
}
// (el arranque está al final del archivo: con defer el script corre de inmediato y antes debe declararse todo)

// ---------------------------------------------------------------------------
// Fecha del evento: calendario propio (reemplaza al <input type="date">, que queda solo si no hay JavaScript)
// - Mínimo de días de anticipación (Ajustes del panel; 3 por defecto)
// - Fechas bloqueadas y días con la capacidad cubierta (función pública fechas_no_disponibles)
// - Modo "cerrado temporalmente" (no se puede elegir antes de la fecha de regreso)
// - Días sin servicio según el horario de Ajustes (p. ej. sábado cerrado)
// El servidor (evaluar_fecha en crear_pedido_web) revisa lo mismo al recibir el pedido.
// ---------------------------------------------------------------------------
const RANGO_DIAS = 180;
let calendario = null;
let preciosDesde = {}; // Ajustes del panel: { mini: 250, chico: 450, … } (claves de BUILDER_TAMANOS)

function reglasBase(ajustes, noDisponibles) {
  const hoy = hoyMx();
  // Sin datos todavía: los días que publicó el build (data-dias del título), o 3
  const publicado = Number((document.querySelector('[data-cdc="titulo-fecha"]') || { dataset: {} }).dataset.dias);
  const anticipacion = ajustes && Number.isInteger(ajustes.dias_anticipacion) ? ajustes.dias_anticipacion : Number.isInteger(publicado) ? publicado : 3;
  return {
    hoy,
    anticipacion,
    minima: sumarDias(hoy, anticipacion),
    maxima: sumarDias(hoy, RANGO_DIAS),
    noDisponibles: new Set(noDisponibles || []),
    cerrado: !!(ajustes && ajustes.cerrado),
    cerradoHasta: (ajustes && ajustes.cerrado_hasta) || null,
    horario: (ajustes && ajustes.horario && typeof ajustes.horario === "object") ? ajustes.horario : null,
  };
}

/** Primer día disponible a partir de la fecha mínima. */
function primeraDisponible(reglas) {
  for (let d = reglas.minima; d <= reglas.maxima; d = sumarDias(d, 1)) if (!motivoNoDisponible(d, reglas)) return d;
  return null;
}

function elegirFecha(iso) {
  configPastel.fechaEntrega = iso || "";
  const input = document.getElementById("builderFecha");
  if (input) input.value = iso || "";
  ocultarErrorFecha();
  actualizarResumenBuilder();
}

function iniciarCalendario() {
  const contenedor = document.getElementById("calendarioPedido");
  const input = document.getElementById("builderFecha");
  if (!contenedor) return;

  // Mientras llegan los datos: solo la regla de anticipación (la publicada en el build)
  let reglas = reglasBase(null, []);
  const inicial = primeraDisponible(reglas);
  calendario = crearCalendario(contenedor, { reglas, seleccion: inicial, alElegir: elegirFecha });
  contenedor.hidden = false;
  if (input) { input.type = "hidden"; input.removeAttribute("aria-label"); }
  elegirFecha(inicial);

  // Datos reales: ajustes + fechas no disponibles (si Supabase no responde, queda la regla de 3 días)
  Promise.all([
    rest("ajustes?select=dias_anticipacion,cerrado,cerrado_hasta,cerrado_mensaje,precios_desde,horario&id=eq.1"),
    rest("rpc/fechas_no_disponibles", { metodo: "POST", cuerpo: { desde: reglas.hoy, hasta: sumarDias(reglas.hoy, RANGO_DIAS) } }),
  ]).then(([ajustes, fechas]) => {
    const aj = Array.isArray(ajustes) ? ajustes[0] : null;
    if (aj) { preciosDesde = aj.precios_desde || {}; pintarPreciosTamano(); }
    if (!aj && !Array.isArray(fechas)) return;
    reglas = reglasBase(aj, Array.isArray(fechas) ? fechas : []);
    calendario.actualizar(reglas);
    const titulo = document.querySelector('[data-cdc="titulo-fecha"]');
    if (titulo) titulo.textContent = tituloFechaEvento(reglas.anticipacion);
    // Si la fecha propuesta resultó no disponible, se propone la primera libre
    if (!calendario.valor()) {
      const primera = primeraDisponible(reglas);
      if (primera) calendario.seleccionar(primera);
    }
    const aviso = document.getElementById("avisoCerrado");
    if (aviso) {
      aviso.hidden = !reglas.cerrado;
      if (reglas.cerrado) {
        aviso.textContent = (aj.cerrado_mensaje || "Por ahora no estamos tomando pedidos.") +
          (reglas.cerradoHasta ? ` Puedes elegir una fecha a partir del ${etiquetaLarga(reglas.cerradoHasta)}.` : "");
      }
    }
    document.documentElement.dataset.cdcCalendario = "ok";
  });
}

function mostrarErrorFecha(texto) {
  const p = document.getElementById("calendarioMensaje");
  if (p) { p.textContent = texto; p.hidden = false; }
}
function ocultarErrorFecha() {
  const p = document.getElementById("calendarioMensaje");
  if (p) { p.hidden = true; p.textContent = ""; }
}

/** Antes de abrir WhatsApp o el formulario: la fecha debe estar elegida y disponible. Devuelve true si está bien. */
function validarFechaAntesDeEnviar(e) {
  if (!calendario) return true;
  const iso = calendario.valor();
  const motivo = iso ? motivoNoDisponible(iso, calendario.reglas()) : "elige la fecha de tu evento";
  if (!motivo) return true;
  e.preventDefault();
  e.stopPropagation(); // tampoco se cuenta como clic a WhatsApp
  mostrarErrorFecha(iso ? `El ${etiquetaLarga(iso)} no está disponible (${motivo}). Elige otra fecha.` : "Elige en el calendario la fecha de tu evento.");
  const paso = document.getElementById("pasoFecha");
  if (paso) paso.scrollIntoView({ behavior: "smooth", block: "center" });
  setTimeout(() => calendario.enfocar(), 350);
  return false;
}

/** Precio "desde" del tamaño elegido según Ajustes (claves fijas: mini, chico, mediano, grande, extra, fiesta). */
function precioReferencia(tamanoKey) {
  return precioTamano(preciosDesde, tamanoKey);
}

/** "Desde $X" en cada tarjeta de tamaño con precio (el build ya lo pinta; aquí se actualiza con Ajustes en vivo). */
function pintarPreciosTamano() {
  document.querySelectorAll("[data-precio-tamano]").forEach((el) => {
    const texto = textoPrecioDesde(precioTamano(preciosDesde, el.dataset.precioTamano));
    if (el.textContent !== texto) el.textContent = texto;
    el.hidden = !texto;
  });
}

/** Error junto a un campo del diseñador (texto vacío = quitarlo). No borra lo escrito. */
function errorDeCampo(el, texto) {
  const p = document.getElementById(el.id === "builderCambios" ? "errorCambios" : "errorDedicatoria");
  if (p) { p.textContent = texto; p.hidden = !texto; }
  if (texto) {
    el.setAttribute("aria-invalid", "true");
    el.setAttribute("aria-describedby", `${p ? p.id + " " : ""}${el.id === "builderCambios" ? "contadorCambios" : "contadorDedicatoria"}`);
  } else {
    el.removeAttribute("aria-invalid");
    el.setAttribute("aria-describedby", el.id === "builderCambios" ? "contadorCambios" : "contadorDedicatoria");
  }
}

/** Antes de enviar (pedido o WhatsApp): cambios y dedicatoria con las reglas compartidas. Enfoca el primer error. */
function validarTextosAntesDeEnviar(e) {
  let primero = null;
  for (const [id, validar] of [["builderCambios", validarCambios], ["builderDedicatoria", validarDedicatoria]]) {
    const el = document.getElementById(id);
    if (!el) continue;
    const r = validar(el.value);
    errorDeCampo(el, r.error || "");
    if (r.error && !primero) primero = el;
  }
  if (!primero) return true;
  e.preventDefault();
  e.stopPropagation();
  primero.scrollIntoView({ behavior: "smooth", block: "center" });
  primero.focus({ preventScroll: true });
  return false;
}

/** Lo que falta para "Enviar pedido" (en palabras del cliente). */
function pendientesPastel() {
  const faltan = [];
  const iso = calendario ? calendario.valor() : configPastel.fechaEntrega;
  if (!iso || (calendario && motivoNoDisponible(iso, calendario.reglas()))) faltan.push("una fecha disponible");
  const ded = document.getElementById("builderDedicatoria");
  if (ded && validarDedicatoria(ded.value).error) faltan.push("revisar la dedicatoria");
  const cam = document.getElementById("builderCambios");
  if (cam && validarCambios(cam.value).error) faltan.push("revisar los cambios");
  if (configPastel.fotos.some((f) => !f.blob)) faltan.push("esperar a que tus fotos estén listas");
  return faltan;
}

/** "Enviar pedido" apagado (aria-disabled) hasta que todo está listo; debajo, "Completa: …". */
function revisarBotonPastel() {
  const b = document.getElementById("btnEnviarPedidoPastel");
  if (b && b.getAttribute("aria-busy") !== "true") pintarPendientes(b, document.getElementById("pastelFaltan"), pendientesPastel());
}

/** "Enviar pedido": abre el formulario de pedido con la configuración del pastel. */
function enviarPedidoPastel(e) {
  const boton = e.currentTarget;
  if (boton && boton.getAttribute("aria-busy") === "true") return; // ya se está abriendo
  if (!validarTextosAntesDeEnviar(e)) return;
  if (!validarFechaAntesDeEnviar(e)) return;
  if (configPastel.fotos.some((f) => !f.blob)) {
    e.preventDefault();
    mostrarEstadoFotos("Espera un momento: estamos preparando tus fotos.");
    return;
  }
  const tam = BUILDER_TAMANOS[configPastel.tamanoKey] || BUILDER_TAMANOS.mediano;
  const d = configPastel.diseno;
  const nFotos = configPastel.fotos.length;
  const partes = [`Pastel ${tam.nombre} (${tam.porciones})`];
  if (d) partes.push(`Basado en: ${d.nombre}`);
  partes.push(`Pan: ${configPastel.saborPan}`, `Relleno: ${configPastel.relleno}`, `Ocasión: ${configPastel.tematica}`);
  if (configPastel.dedicatoria) partes.push(`Dedicatoria: "${configPastel.dedicatoria}"`);
  if (configPastel.cambios) partes.push(`Cambios: ${configPastel.cambios}`);
  const cotizacion = {
    resumen: partes.join(" · ").slice(0, 900), tamano: tam.nombre, porciones: tam.porciones, pan: configPastel.saborPan,
    relleno: configPastel.relleno, ocasion: configPastel.tematica, dedicatoria: configPastel.dedicatoria || null,
    referencia: d ? d.nombre : null, cambios: configPastel.cambios || null, fotos: nFotos || null,
  };
  const wa = document.getElementById("btnCotizarPastelWa");
  const soltar = boton ? ocupar(boton, "Abriendo…") : () => {};
  const listo = () => { soltar(); revisarBotonPastel(); };
  window.cdcCargarPedido().then((p) => p.abrir({
    tipo: "pastel", fecha: configPastel.fechaEntrega, cotizacion, precioReferencia: precioReferencia(configPastel.tamanoKey),
    diseno: d ? { ref: d.ref, nombre: d.nombre, url: d.url, imagen: d.imagen } : null,
    fotos: configPastel.fotos.map((f) => ({ blob: f.blob, tipo: f.tipo, url: f.url })),
    whatsappHref: wa ? wa.href : "",
    alCambiarFecha: () => {
      const paso = document.getElementById("pasoFecha");
      if (paso) paso.scrollIntoView({ behavior: "smooth", block: "center" });
      setTimeout(() => calendario && calendario.enfocar(), 350);
    },
  })).then(listo, () => { listo(); if (wa) window.open(wa.href, "_blank", "noopener"); });
}

// Vincular listeners a los selectores interactivos
function vincularEventosBuilder() {
  // 1. Selector de tamaño
  const tamanoCards = document.querySelectorAll(".builder-tamano-card");
  tamanoCards.forEach(card => {
    card.addEventListener("click", () => {
      tamanoCards.forEach(c => c.classList.remove("active"));
      card.classList.add("active");
      configPastel.tamanoKey = card.dataset.tamano;
      actualizarResumenBuilder();
    });
  });

  // 2. Selector de sabor de pan
  const panPills = document.querySelectorAll(".builder-pan-pill");
  panPills.forEach(pill => {
    pill.addEventListener("click", () => {
      panPills.forEach(p => p.classList.remove("active"));
      pill.classList.add("active");
      configPastel.saborPan = pill.dataset.pan;
      actualizarResumenBuilder();
    });
  });

  // 3. Selector de relleno
  const rellenoPills = document.querySelectorAll(".builder-relleno-pill");
  rellenoPills.forEach(pill => {
    pill.addEventListener("click", () => {
      rellenoPills.forEach(p => p.classList.remove("active"));
      pill.classList.add("active");
      configPastel.relleno = pill.dataset.relleno;
      actualizarResumenBuilder();
    });
  });

  // 3b. Cambios o detalles del diseño y 4. dedicatoria: se guardan limpios (mismas reglas que el servidor)
  for (const [id, clave, validar, max, extra] of [
    ["builderCambios", "cambios", validarCambios, LIMITES.cambios, ""],
    ["builderDedicatoria", "dedicatoria", validarDedicatoria, LIMITES.dedicatoria, " · sin emojis"],
  ]) {
    const el = document.getElementById(id);
    if (!el) continue;
    const pintar = () => {
      configPastel[clave] = validar(el.value).valor;
      const cont = document.querySelector(`[data-contador-de="${id}"]`);
      if (cont) cont.textContent = contador(el.value, max) + extra;
      if (el.getAttribute("aria-invalid")) errorDeCampo(el, "");
      actualizarResumenBuilder();
    };
    el.addEventListener("input", pintar);
    if (el.value) pintar(); // el navegador pudo restaurar lo escrito
  }

  // 5. Input tematica
  const inputTematica = document.getElementById("builderTematica");
  if (inputTematica) {
    inputTematica.addEventListener("change", (e) => {
      configPastel.tematica = e.target.value;
      actualizarResumenBuilder();
    });
  }

  // 6. Input fecha (solo se usa si el calendario no pudo cargarse)
  const inputFecha = document.getElementById("builderFecha");
  if (inputFecha) {
    inputFecha.addEventListener("change", (e) => {
      configPastel.fechaEntrega = e.target.value;
      actualizarResumenBuilder();
    });
  }

  // 7. Antes de abrir WhatsApp se valida la fecha
  const btnEnviar = document.getElementById("btnCotizarPastelWa");
  if (btnEnviar) btnEnviar.addEventListener("click", (e) => { if (validarTextosAntesDeEnviar(e)) validarFechaAntesDeEnviar(e); });
  const btnPedido = document.getElementById("btnEnviarPedidoPastel");
  if (btnPedido) btnPedido.addEventListener("click", enviarPedidoPastel);
}

// Actualizar resumen en vivo sin precios
function actualizarResumenBuilder() {
  const tamData = BUILDER_TAMANOS[configPastel.tamanoKey] || BUILDER_TAMANOS["mediano"];
  const d = configPastel.diseno;
  const nFotos = configPastel.fotos.length;

  // Actualizar DOM del resumen
  const elNombre = document.getElementById("resumenTamano");
  const elPan = document.getElementById("resumenPan");
  const elRelleno = document.getElementById("resumenRelleno");
  const elFecha = document.getElementById("resumenFecha");
  const btnWa = document.getElementById("btnCotizarPastelWa");
  revisarBotonPastel();

  if (elNombre) elNombre.textContent = `${tamData.nombre} (${tamData.porciones})`;
  if (elPan) elPan.textContent = configPastel.saborPan;
  if (elRelleno) elRelleno.textContent = configPastel.relleno;
  if (elFecha) elFecha.textContent = formatearFecha(configPastel.fechaEntrega);
  const filaDiseno = document.getElementById("resumenDisenoFila");
  if (filaDiseno) { filaDiseno.hidden = !d; document.getElementById("resumenDiseno").textContent = d ? d.nombre : ""; }
  const filaFotos = document.getElementById("resumenFotosFila");
  if (filaFotos) { filaFotos.hidden = !nFotos; document.getElementById("resumenFotos").textContent = `${nFotos} foto${nFotos === 1 ? "" : "s"}`; }

  // Construir mensaje estructurado para WhatsApp
  let mensaje = `¡Hola, Corazón de Coco! Me gustaría cotizar este pastel personalizado:\n\n`;
  if (d) mensaje += `• Basado en el diseño: ${d.nombre} (${urlPublica(d.url)})\n`;
  mensaje += `• Tamaño: ${tamData.nombre} (${tamData.porciones})\n`;
  mensaje += `• Bizcocho: ${configPastel.saborPan}\n`;
  mensaje += `• Relleno: ${configPastel.relleno}\n`;
  mensaje += `• Ocasión: ${configPastel.tematica}\n`;
  if (configPastel.dedicatoria) {
    mensaje += `• Dedicatoria: "${configPastel.dedicatoria}"\n`;
  }
  if (configPastel.cambios) mensaje += `• Cambios o detalles: ${configPastel.cambios}\n`;
  if (nFotos) mensaje += `• Te envío ${nFotos} foto${nFotos === 1 ? "" : "s"} de referencia por aquí.\n`;
  mensaje += `• Fecha del evento: ${formatearFecha(configPastel.fechaEntrega)}\n\n`;
  mensaje += `¿Me podrían compartir la cotización y disponibilidad en agenda? ¡Muchas gracias!`;
  if (btnWa) {
    btnWa.href = `https://wa.me/${window.WHATSAPP_NUMERO}?text=${encodeURIComponent(mensaje)}`;
  }
}

/** URL pública (la de la etiqueta canonical: en pruebas también apunta al sitio real). */
function urlPublica(ruta) {
  const canonical = document.querySelector('link[rel="canonical"]');
  const base = canonical ? new URL(canonical.href).origin : location.origin;
  return new URL(ruta, base).href;
}

// ---------------------------------------------------------------------------
// Diseño de referencia del catálogo
// ---------------------------------------------------------------------------
let disenos = null;
function cargarDisenos() {
  if (!disenos) {
    disenos = fetch("/datos/disenos.json", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => { disenos = null; return {}; });
  }
  return disenos;
}

function pintarDiseno() {
  const d = configPastel.diseno;
  const caja = document.getElementById("referenciaDiseno");
  if (!caja) return;
  caja.hidden = !d;
  if (!d) return;
  document.getElementById("referenciaDisenoNombre").textContent = d.nombre;
  const img = document.getElementById("referenciaDisenoImg");
  if (d.imagen) { img.src = d.imagen; img.hidden = false; } else { img.removeAttribute("src"); img.hidden = true; }
  const ver = document.getElementById("referenciaDisenoVer");
  ver.href = d.url;
  ver.textContent = "Ver en el catálogo";
}

/** Pone en la URL el diseño elegido (al recargar o compartir la página se conserva). */
function recordarEnUrl(ref) {
  const u = new URL(location.href);
  if (ref) u.searchParams.set("diseno", ref); else u.searchParams.delete("diseno");
  history.replaceState(history.state, "", u.pathname + (u.search ? u.search.replace(/%2F/gi, "/") : "") + u.hash);
}

/** Busca el diseño en el catálogo; respaldo: { nombre, imagen } (p. ej. de la tarjeta de inspiración). */
async function ponerDiseno(ref, respaldo) {
  if (!REF_VALIDA.test(ref || "")) return false;
  const lista = await cargarDisenos();
  const x = lista[ref];
  if (!x && !respaldo) return false;
  configPastel.diseno = { ref, nombre: x ? x.n : respaldo.nombre, imagen: x ? x.f : respaldo.imagen, url: `/catalogo/${ref}` };
  recordarEnUrl(ref);
  pintarDiseno();
  actualizarResumenBuilder();
  return true;
}

function quitarDiseno() {
  configPastel.diseno = null;
  recordarEnUrl(null);
  pintarDiseno();
  actualizarResumenBuilder();
  const paso = document.getElementById("pasoReferencias");
  const foco = document.getElementById("refInput");
  if (paso) paso.scrollIntoView({ behavior: "smooth", block: "start" });
  if (foco) setTimeout(() => foco.focus({ preventScroll: true }), 300);
}

/** Marca una opción (tamaño, pan, relleno) como si se hubiera tocado. */
function elegirOpcion(selector, atributo, valor) {
  if (!valor) return;
  const el = [...document.querySelectorAll(selector)].find((x) => x.dataset[atributo] === valor);
  if (el) el.click();
}

// "Cargar este estilo" (inspiración): diseño de referencia + tamaño, sabor, relleno y ocasión sugeridos
window.precargarDisenoEnBuilder = function(datos, boton) {
  const d = typeof datos === "string" ? { diseno: datos } : (datos || {});
  elegirOpcion(".builder-tamano-card", "tamano", d.tamano);
  elegirOpcion(".builder-pan-pill", "pan", d.pan);
  elegirOpcion(".builder-relleno-pill", "relleno", d.relleno);
  const ocasion = document.getElementById("builderTematica");
  if (ocasion && d.ocasion && [...ocasion.options].some((o) => o.value === d.ocasion)) {
    ocasion.value = d.ocasion;
    configPastel.tematica = d.ocasion;
  }
  const img = boton && boton.closest(".boutique-item") ? boton.closest(".boutique-item").querySelector("img") : null;
  ponerDiseno(d.ref, { nombre: d.diseno || "Diseño del catálogo", imagen: img ? img.currentSrc || img.src : "" });

  // Scroll suave al builder
  const seccion = document.getElementById("pastel-builder");
  if (seccion) {
    seccion.scrollIntoView({ behavior: "smooth" });
  }

  actualizarResumenBuilder();
};

// ---------------------------------------------------------------------------
// Fotos del cliente
// ---------------------------------------------------------------------------
function mostrarEstadoFotos(texto, error = false) {
  const p = document.getElementById("refEstado");
  if (!p) return;
  p.textContent = texto || "";
  p.classList.toggle("error", !!error);
}

function pintarFotos() {
  const caja = document.getElementById("refFotos");
  const agregar = document.getElementById("refAgregar");
  if (!caja || !agregar) return;
  caja.querySelectorAll(".ref-foto").forEach((n) => n.remove());
  configPastel.fotos.forEach((f, i) => {
    const fig = document.createElement("figure");
    fig.className = `ref-foto${f.blob ? "" : " procesando"}`;
    fig.dataset.foto = f.id;
    fig.innerHTML = `${f.url ? `<img src="${f.url}" alt="Tu foto ${i + 1}">` : ""}
      <button type="button" class="ref-foto-quitar" data-builder="quitar-foto" data-id="${f.id}" aria-label="Quitar la foto ${i + 1}"><i class="fa fa-times"></i></button>`;
    caja.insertBefore(fig, agregar);
  });
  agregar.hidden = configPastel.fotos.length >= MAX_FOTOS;
}

let siguienteId = 1;
async function agregarFotos(archivos) {
  const libres = MAX_FOTOS - configPastel.fotos.length;
  const lista = [...archivos].slice(0, Math.max(0, libres));
  if (!lista.length) return;
  const avisoDeMas = archivos.length > lista.length ? `Solo caben ${MAX_FOTOS} fotos; usamos las primeras.` : "";
  const nuevas = lista.map((archivo) => ({ id: siguienteId++, archivo, blob: null, tipo: null, url: "" }));
  configPastel.fotos.push(...nuevas);
  pintarFotos();
  revisarBotonPastel();
  mostrarEstadoFotos(avisoDeMas || "Preparando tus fotos…");
  let fallidas = 0;
  await Promise.all(nuevas.map(async (f) => {
    try {
      const r = await comprimirFoto(f.archivo);
      f.blob = r.blob; f.tipo = r.tipo; f.url = URL.createObjectURL(r.blob);
    } catch (e) {
      fallidas++;
      configPastel.fotos = configPastel.fotos.filter((x) => x !== f);
    }
    delete f.archivo;
  }));
  pintarFotos();
  actualizarResumenBuilder();
  const n = configPastel.fotos.length;
  if (fallidas) mostrarEstadoFotos(`${fallidas === 1 ? "Una foto no se pudo abrir" : "Algunas fotos no se pudieron abrir"}. Prueba con otra (JPG o PNG).`, true);
  else mostrarEstadoFotos(avisoDeMas || `${n} de ${MAX_FOTOS} fotos listas. Se envían junto con tu pedido.`);
}

function quitarFoto(id) {
  const f = configPastel.fotos.find((x) => String(x.id) === String(id));
  if (!f) return;
  if (f.url) URL.revokeObjectURL(f.url);
  configPastel.fotos = configPastel.fotos.filter((x) => x !== f);
  pintarFotos();
  actualizarResumenBuilder();
  mostrarEstadoFotos(configPastel.fotos.length ? `${configPastel.fotos.length} de ${MAX_FOTOS} fotos listas.` : "Quitaste la foto.");
  const input = document.getElementById("refInput");
  if (input) input.focus({ preventScroll: true });
}

function iniciarReferencias() {
  const input = document.getElementById("refInput");
  if (input) {
    input.addEventListener("change", () => {
      const archivos = input.files ? [...input.files] : [];
      input.value = ""; // permite volver a elegir la misma foto
      agregarFotos(archivos);
    });
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest ? e.target.closest("[data-builder]") : null;
    if (!b) return;
    if (b.dataset.builder === "quitar-diseno") quitarDiseno();
    if (b.dataset.builder === "quitar-foto") quitarFoto(b.dataset.id);
  });
  // /disenar?diseno=<categoria>/<slug>: viene de "Pedir este diseño" en el catálogo
  const ref = new URLSearchParams(location.search).get("diseno");
  if (ref) {
    ponerDiseno(ref).then((ok) => {
      if (!ok) { recordarEnUrl(null); return; }
      document.documentElement.dataset.cdcDiseno = "ok";
    });
  }
}

function formatearFecha(fechaStr) {
  if (!fechaStr) return "Por definir";
  try {
    const [y, m, d] = fechaStr.split("-");
    const f = new Date(y, m - 1, d);
    return f.toLocaleDateString("es-MX", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
  } catch (e) {
    return fechaStr;
  }
}

// Arranque (al final, después de declarar todo lo que usa)
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciarBuilder);
else iniciarBuilder();
