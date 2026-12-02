/**
 * ==========================================================================
 * CORAZÓN DE COCO - PASTEL BUILDER INTERACTIVO
 * Cotizador y diseñador paso a paso sin precios fijos.
 * Envío de solicitud directa a WhatsApp para presupuesto a la medida.
 * ==========================================================================
 */
import { crearCalendario } from "./comun/calendario.mjs";
import { hoyMx, sumarDias, etiquetaLarga, motivoNoDisponible } from "./comun/fechas.mjs";
import { rest } from "./comun/supabase.mjs";

const BUILDER_TAMANOS = {
  "mini": { nombre: "Mini / Pareja", porciones: "1 a 2 personas" },
  "chico": { nombre: "Chico", porciones: "8 a 10 personas" },
  "mediano": { nombre: "Mediano", porciones: "15 personas" },
  "grande": { nombre: "Grande", porciones: "20 personas" },
  "extra": { nombre: "Extra Grande", porciones: "30 personas" },
  "fiesta": { nombre: "Fiesta / Pisos", porciones: "40+ personas" }
};

// Estado actual de la configuración
let configPastel = {
  tamanoKey: "mediano",
  saborPan: "Vainilla humedecida en 3 leches",
  relleno: "Crema de avellanas / Chocolate",
  tematica: "Cumpleaños",
  dedicatoria: "",
  fechaEntrega: "",
  fotoReferenciaNombre: ""
};

function iniciarBuilder() {
  iniciarCalendario();
  vincularEventosBuilder();
  actualizarResumenBuilder();
}
// (el arranque está al final del archivo: con defer el script corre de inmediato y antes debe declararse todo)

// ---------------------------------------------------------------------------
// Fecha del evento: calendario propio (reemplaza al <input type="date">, que queda solo si no hay JavaScript)
// - Mínimo de días de anticipación (Ajustes del panel; 3 por defecto)
// - Fechas bloqueadas y días con la capacidad cubierta (función pública fechas_no_disponibles)
// - Modo "cerrado temporalmente" (no se puede elegir antes de la fecha de regreso)
// ---------------------------------------------------------------------------
const RANGO_DIAS = 180;
let calendario = null;
let preciosDesde = {}; // Ajustes del panel: { "Chico (10 personas)": 450, … }

function reglasBase(ajustes, noDisponibles) {
  const hoy = hoyMx();
  const anticipacion = ajustes && Number.isInteger(ajustes.dias_anticipacion) ? ajustes.dias_anticipacion : 3;
  return {
    hoy,
    anticipacion,
    minima: sumarDias(hoy, anticipacion),
    maxima: sumarDias(hoy, RANGO_DIAS),
    noDisponibles: new Set(noDisponibles || []),
    cerrado: !!(ajustes && ajustes.cerrado),
    cerradoHasta: (ajustes && ajustes.cerrado_hasta) || null,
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

  // Mientras llegan los datos: solo la regla de anticipación (3 días)
  let reglas = reglasBase(null, []);
  const inicial = primeraDisponible(reglas);
  calendario = crearCalendario(contenedor, { reglas, seleccion: inicial, alElegir: elegirFecha });
  contenedor.hidden = false;
  if (input) { input.type = "hidden"; input.removeAttribute("aria-label"); }
  elegirFecha(inicial);

  // Datos reales: ajustes + fechas no disponibles (si Supabase no responde, queda la regla de 3 días)
  Promise.all([
    rest("ajustes?select=dias_anticipacion,cerrado,cerrado_hasta,cerrado_mensaje,precios_desde&id=eq.1"),
    rest("rpc/fechas_no_disponibles", { metodo: "POST", cuerpo: { desde: reglas.hoy, hasta: sumarDias(reglas.hoy, RANGO_DIAS) } }),
  ]).then(([ajustes, fechas]) => {
    const aj = Array.isArray(ajustes) ? ajustes[0] : null;
    preciosDesde = (aj && aj.precios_desde) || {};
    if (!aj && !Array.isArray(fechas)) return;
    reglas = reglasBase(aj, Array.isArray(fechas) ? fechas : []);
    calendario.actualizar(reglas);
    const titulo = document.querySelector('[data-cdc="titulo-fecha"]');
    if (titulo) titulo.textContent = `Fecha de tu Evento (Mínimo ${reglas.anticipacion} ${reglas.anticipacion === 1 ? "día" : "días"} de anticipación)`;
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

/** Precio "desde" del tamaño elegido según Ajustes (busca la clave o el nombre del tamaño). */
function precioReferencia(tamanoKey) {
  const t = BUILDER_TAMANOS[tamanoKey];
  const normal = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const entrada = Object.entries(preciosDesde).find(([k]) => normal(k) === tamanoKey || (t && normal(k).startsWith(normal(t.nombre))));
  return entrada && Number(entrada[1]) > 0 ? Number(entrada[1]) : null;
}

/** "Enviar pedido": abre el formulario de pedido con la configuración del pastel. */
function enviarPedidoPastel(e) {
  if (!validarFechaAntesDeEnviar(e)) return;
  const tam = BUILDER_TAMANOS[configPastel.tamanoKey] || BUILDER_TAMANOS.mediano;
  const partes = [`Pastel ${tam.nombre} (${tam.porciones})`, `Pan: ${configPastel.saborPan}`, `Relleno: ${configPastel.relleno}`, `Ocasión: ${configPastel.tematica}`];
  if (configPastel.dedicatoria) partes.push(`Dedicatoria: "${configPastel.dedicatoria}"`);
  if (configPastel.fotoReferenciaNombre) partes.push(`Estilo: ${configPastel.fotoReferenciaNombre}`);
  const cotizacion = {
    resumen: partes.join(" · ").slice(0, 500), tamano: tam.nombre, porciones: tam.porciones, pan: configPastel.saborPan,
    relleno: configPastel.relleno, ocasion: configPastel.tematica, dedicatoria: configPastel.dedicatoria || null,
    referencia: configPastel.fotoReferenciaNombre || null,
  };
  const wa = document.getElementById("btnCotizarPastelWa");
  window.cdcCargarPedido().then((p) => p.abrir({
    tipo: "pastel", fecha: configPastel.fechaEntrega, cotizacion, precioReferencia: precioReferencia(configPastel.tamanoKey),
    whatsappHref: wa ? wa.href : "",
    alCambiarFecha: () => {
      const paso = document.getElementById("pasoFecha");
      if (paso) paso.scrollIntoView({ behavior: "smooth", block: "center" });
      setTimeout(() => calendario && calendario.enfocar(), 350);
    },
  })).catch(() => { if (wa) window.open(wa.href, "_blank", "noopener"); });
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

  // 4. Input dedicatoria
  const inputDedicatoria = document.getElementById("builderDedicatoria");
  if (inputDedicatoria) {
    inputDedicatoria.addEventListener("input", (e) => {
      configPastel.dedicatoria = e.target.value.trim();
      actualizarResumenBuilder();
    });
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
  if (btnEnviar) btnEnviar.addEventListener("click", validarFechaAntesDeEnviar);
  const btnPedido = document.getElementById("btnEnviarPedidoPastel");
  if (btnPedido) btnPedido.addEventListener("click", enviarPedidoPastel);
}

// Actualizar resumen en vivo sin precios
function actualizarResumenBuilder() {
  const tamData = BUILDER_TAMANOS[configPastel.tamanoKey] || BUILDER_TAMANOS["mediano"];

  // Actualizar DOM del resumen
  const elNombre = document.getElementById("resumenTamano");
  const elPan = document.getElementById("resumenPan");
  const elRelleno = document.getElementById("resumenRelleno");
  const elFecha = document.getElementById("resumenFecha");
  const btnWa = document.getElementById("btnCotizarPastelWa");

  if (elNombre) elNombre.textContent = `${tamData.nombre} (${tamData.porciones})`;
  if (elPan) elPan.textContent = configPastel.saborPan;
  if (elRelleno) elRelleno.textContent = configPastel.relleno;
  if (elFecha) elFecha.textContent = formatearFecha(configPastel.fechaEntrega);

  // Construir mensaje estructurado para WhatsApp
  let mensaje = `Hola Corazón de Coco. Me gustaría cotizar este pastel personalizado:\n\n`;
  mensaje += `• Tamaño: ${tamData.nombre} (${tamData.porciones})\n`;
  mensaje += `• Bizcocho: ${configPastel.saborPan}\n`;
  mensaje += `• Relleno: ${configPastel.relleno}\n`;
  mensaje += `• Ocasión: ${configPastel.tematica}\n`;
  if (configPastel.dedicatoria) {
    mensaje += `• Dedicatoria: "${configPastel.dedicatoria}"\n`;
  }
  if (configPastel.fotoReferenciaNombre) {
    mensaje += `• Estilo de referencia: ${configPastel.fotoReferenciaNombre}\n`;
  }
  mensaje += `• Fecha del evento: ${formatearFecha(configPastel.fechaEntrega)}\n\n`;
  mensaje += `¿Me podrían compartir la cotización y disponibilidad en agenda? ¡Muchas gracias!`;
  mensaje += `\n(vía web - cotizador)`;

  if (btnWa) {
    btnWa.href = `https://wa.me/5212881409816?text=${encodeURIComponent(mensaje)}`;
  }
}

// Función para precargar un diseño desde el catálogo visual
window.precargarDisenoEnBuilder = function(nombreDiseno, imagenDiseno) {
  configPastel.fotoReferenciaNombre = nombreDiseno;
  
  const notificacion = document.getElementById("builderDisenoSeleccionadoAviso");
  if (notificacion) {
    notificacion.innerHTML = `
      <div class="alert alert-success d-flex align-items-center" style="border-radius: 14px; background: #fde7eb; color: #2E4057; border: 1.5px solid #e8c4b0; padding: 14px 18px;">
        <i class="fa fa-check-circle mr-2" style="color: #2E4057; font-size: 1.2rem;"></i>
        <span>Estilo de referencia seleccionado: <strong>${nombreDiseno}</strong></span>
      </div>
    `;
    notificacion.style.display = "block";
  }

  // Scroll suave al builder
  const seccion = document.getElementById("pastel-builder");
  if (seccion) {
    seccion.scrollIntoView({ behavior: "smooth" });
  }

  actualizarResumenBuilder();
};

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
