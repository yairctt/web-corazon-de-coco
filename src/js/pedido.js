/**
 * pedido.js - Formulario de pedido del sitio (rebanadas desde la bandeja y pastel desde el cotizador).
 * Se carga solo cuando el cliente toca "Hacer pedido" (window.cdcCargarPedido en custom.js),
 * así la portada no carga este código ni Cloudflare Turnstile.
 *
 * Flujo: día y horario (reglas de Supabase: evaluar_fecha) → recoger o domicilio → datos → aviso de privacidad →
 * Turnstile → POST /api/pedido → confirmación con folio, enlace de seguimiento y "Confirmar ahora por WhatsApp".
 *
 * Validación: mismas reglas que /api/pedido (src/js/comun/validacion.mjs). Los errores se muestran junto a cada campo
 * sin borrar lo escrito. "Enviar pedido" queda con aria-disabled (y "Completa: …" debajo) hasta que todo es válido;
 * al tocarlo así, marca y enfoca el primer campo pendiente. Mientras envía: spinner y sin doble envío.
 * Pastel: "Indicaciones de entrega" solo existe con entrega a domicilio (al pasar a recoger se oculta y se borra).
 *
 * Pastel con fotos de referencia: al enviar, POST /api/referencias (con el token de Turnstile) entrega una URL
 * firmada por foto y un "pase"; el navegador sube las fotos al bucket privado y luego manda el pedido con el pase
 * (el token de Turnstile solo sirve una vez). Si el pedido falla, el reintento reutiliza las fotos ya subidas.
 */
import { esc, textoMetodosPago } from "./comun/sitio.mjs";
import { pintarPendientes, faltanDe, ocupar } from "./comun/boton-estado.mjs";
import { rest } from "./comun/supabase.mjs";
import { hoyMx, sumarDias, etiquetaLarga } from "./comun/fechas.mjs";
import { LIMITES, validarPedido, filtrarTelefono, contador } from "./comun/validacion.mjs";
import { numeroWa } from "./comun/whatsapp.cjs";

const meta = (n) => (document.querySelector(`meta[name="${n}"]`) || {}).content || "";
const TURNSTILE_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const dinero = (n) => `$${Number(n).toLocaleString("es-MX", { maximumFractionDigits: 2 })}`;
const capital = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const MOTIVOS = {
  cerrado: "Por ahora no estamos tomando pedidos",
  fecha_pasada: "Ya pasó",
  fecha_bloqueada: "Sin disponibilidad",
  dia_lleno: "Agenda llena",
  dia_cerrado: "No abrimos",
  hora_limite_pasada: "Ya no alcanzamos hoy",
  falta_anticipacion: "Se necesita más anticipación",
  rebanadas_solo_hoy_o_manana: "Solo hoy o mañana",
  fecha_muy_lejana: "Todavía no abrimos esa fecha",
};

// ---------------------------------------------------------------------------- Turnstile
let turnstileListo = null;
function cargarTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!turnstileListo) {
    turnstileListo = new Promise((ok, mal) => {
      const s = document.createElement("script");
      s.src = TURNSTILE_SRC;
      s.async = true;
      s.addEventListener("load", () => (window.turnstile ? ok(window.turnstile) : mal(new Error("turnstile"))));
      s.addEventListener("error", () => { turnstileListo = null; mal(new Error("turnstile")); });
      document.head.appendChild(s);
    });
  }
  return turnstileListo;
}

// ---------------------------------------------------------------------------- Estilos del formulario
// Van en su propio archivo (no bloquean la carga de las páginas) y se piden antes de mostrar el formulario.
let estilosListos = null;
function cargarEstilos() {
  const href = meta("cdc-css-pedido");
  if (!href || document.querySelector(`link[href="${href}"]`)) return estilosListos || Promise.resolve();
  estilosListos = new Promise((ok) => {
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = href;
    l.addEventListener("load", ok);
    l.addEventListener("error", ok); // sin estilos, el formulario igual funciona
    document.head.appendChild(l);
  });
  return estilosListos;
}

/** URL pública (la de la etiqueta canonical: en pruebas también apunta al sitio real). */
function urlPublica(ruta) {
  const canonical = document.querySelector('link[rel="canonical"]');
  const base = canonical ? new URL(canonical.href).origin : location.origin;
  return new URL(ruta, base).href;
}

// ---------------------------------------------------------------------------- Formulario
let abierto = null;

function cerrar() {
  if (!abierto) return;
  const { capa, previo, widget } = abierto;
  if (widget !== null && window.turnstile) { try { window.turnstile.remove(widget); } catch (e) { /* nada */ } }
  capa.remove();
  document.removeEventListener("keydown", abierto.tecla, true);
  if (typeof window.unlockBodyScroll === "function") window.unlockBodyScroll();
  abierto = null;
  if (previo && previo.focus) previo.focus({ preventScroll: true });
}

function resumenHtml(o) {
  if (o.tipo === "rebanadas") {
    const total = o.items.reduce((s, i) => s + i.precio * i.cantidad, 0);
    return `<ul class="pedido-lista">${o.items.map((i) => `<li><span>${i.cantidad}× ${esc(i.nombre)}</span><strong>${dinero(i.precio * i.cantidad)}</strong></li>`).join("")}</ul>
      <p class="pedido-total"><span>Total</span><strong data-total-base="${total}">${dinero(total)}</strong></p>`;
  }
  const n = (o.fotos || []).length;
  const referencia = o.diseno || n ? `<div class="pedido-referencias">
      ${o.diseno ? `<p class="pedido-referencia">${o.diseno.imagen ? `<img src="${esc(o.diseno.imagen)}" alt="" width="48" height="48">` : ""}<span>Basado en: <strong>${esc(o.diseno.nombre)}</strong></span></p>` : ""}
      ${n ? `<div class="pedido-fotos">${o.fotos.map((f, i) => `<img src="${esc(f.url)}" alt="Tu foto ${i + 1}" width="48" height="48">`).join("")}<span>${n} foto${n === 1 ? "" : "s"} de referencia</span></div>` : ""}
    </div>` : "";
  return `<p class="pedido-resumen-pastel">${esc(o.cotizacion.resumen)}</p>
    ${referencia}
    ${o.precioReferencia ? `<p class="pedido-nota">Precio desde <strong>${dinero(o.precioReferencia)}</strong> como referencia. El total se confirma por WhatsApp según la decoración.</p>` : `<p class="pedido-nota">El precio se confirma por WhatsApp según el tamaño y la decoración.</p>`}`;
}

function html(o) {
  const fechaPastel = o.tipo === "pastel"
    ? `<div class="pedido-campo"><span class="pedido-etiqueta">Fecha</span>
        <p class="pedido-fecha-fija"><strong>${esc(capital(etiquetaLarga(o.fecha)))}</strong>
        <button type="button" class="pedido-enlace" data-accion-pedido="cambiar-fecha">Cambiar</button></p></div>`
    : `<fieldset class="pedido-campo"><legend class="pedido-etiqueta">¿Para cuándo?</legend><div class="pedido-opciones" id="pedidoDias" role="radiogroup"><p class="pedido-nota">Cargando días…</p></div></fieldset>`;
  return `
    <div class="pedido-panel" role="dialog" aria-modal="true" aria-labelledby="pedidoTitulo" tabindex="-1">
      <div class="pedido-cabecera">
        <h2 id="pedidoTitulo">${o.tipo === "pastel" ? "Pedir mi pastel" : "Tu pedido"}</h2>
        <button type="button" class="pedido-cerrar" data-accion-pedido="cerrar" aria-label="Cerrar">&times;</button>
      </div>
      <div class="pedido-cuerpo" id="pedidoCuerpo">
        <section class="pedido-resumen">${resumenHtml(o)}</section>
        <form id="pedidoForm" novalidate>
          ${fechaPastel}
          <fieldset class="pedido-campo" id="pedidoCampoFranja"><legend class="pedido-etiqueta">Horario</legend><div class="pedido-opciones" id="pedidoFranjas" role="radiogroup"><p class="pedido-nota">Elige primero el día.</p></div></fieldset>
          <fieldset class="pedido-campo"><legend class="pedido-etiqueta">Entrega</legend>
            <div class="pedido-opciones" role="radiogroup">
              <label class="pedido-opcion"><input type="radio" name="entrega" value="recoger" checked><span>Paso a recogerlo</span></label>
              <label class="pedido-opcion" id="pedidoOpcionDomicilio"><input type="radio" name="entrega" value="domicilio"><span>A domicilio</span></label>
            </div>
            <p class="pedido-nota" id="pedidoNotaEntrega">Te compartimos la ubicación por WhatsApp al confirmar tu pedido.</p>
          </fieldset>
          <div id="pedidoDomicilio" hidden>
            <label class="pedido-campo"><span class="pedido-etiqueta">Colonia</span>
              <select name="zona_id" class="pedido-entrada" id="pedidoZona"><option value="">Elige tu colonia…</option></select></label>
            <label class="pedido-campo" id="pedidoCampoColonia" hidden><span class="pedido-etiqueta">¿Cuál es tu colonia?</span>
              <input name="colonia" class="pedido-entrada" maxlength="${LIMITES.colonia.max}" autocomplete="address-level3"></label>
            <label class="pedido-campo"><span class="pedido-etiqueta">Dirección</span>
              <textarea name="direccion" class="pedido-entrada" rows="2" maxlength="${LIMITES.direccion.max}" autocomplete="street-address" placeholder="Calle, número y referencias"></textarea></label>
          </div>
          <label class="pedido-campo"><span class="pedido-etiqueta">Tu nombre</span>
            <input name="nombre" class="pedido-entrada" maxlength="${LIMITES.nombre.max}" autocomplete="name" required></label>
          <label class="pedido-campo"><span class="pedido-etiqueta">Tu WhatsApp</span>
            <input name="telefono" class="pedido-entrada" type="tel" inputmode="numeric" maxlength="${LIMITES.telefonoEscrito}" autocomplete="tel-national" placeholder="10 dígitos" required></label>
          <label class="pedido-campo"><span class="pedido-etiqueta">Correo <small>(opcional)</small></span>
            <input name="correo" class="pedido-entrada" type="email" inputmode="email" maxlength="${LIMITES.correo}" autocomplete="email" autocapitalize="off" spellcheck="false" placeholder="nombre@ejemplo.com" aria-describedby="pedidoNotaCorreo">
            <span class="pedido-nota" id="pedidoNotaCorreo">Te mandamos la confirmación y el seguimiento.</span></label>
          <label class="pedido-campo" id="pedidoCampoNotas"${o.tipo === "pastel" ? " hidden" : ""}>${o.tipo === "pastel"
            ? '<span class="pedido-etiqueta">Indicaciones de entrega <small>(opcional)</small></span>'
            : '<span class="pedido-etiqueta">Notas <small>(opcional)</small></span>'}
            <textarea name="notas" class="pedido-entrada" rows="2" maxlength="${LIMITES.notas}" aria-describedby="pedidoContadorNotas" placeholder="${o.tipo === "pastel" ? "Ej. Casa de portón blanco, tocar el timbre; entregar a mi hermana Laura" : "Algo que debamos saber de tu pedido"}"></textarea>
            <span class="pedido-contador" id="pedidoContadorNotas" data-contador="notas">${contador("", LIMITES.notas)}</span></label>
          <label class="pedido-aviso"><input type="checkbox" name="aviso_privacidad" required>
            <span>Leí y acepto el <a href="/aviso-de-privacidad" target="_blank" rel="noopener">aviso de privacidad</a>.</span></label>
          <div class="pedido-turnstile" id="pedidoTurnstile"></div>
          <p class="pedido-error" id="pedidoError" role="alert" hidden></p>
          <button type="submit" class="pedido-enviar" id="pedidoEnviar" aria-disabled="true" aria-describedby="pedidoFaltan">Enviar pedido</button>
          <p class="cdc-faltan" id="pedidoFaltan" aria-live="polite">Completa: tus datos.</p>
          ${o.whatsappHref ? `<a class="pedido-alterno" href="${esc(o.whatsappHref)}" target="_blank" rel="noopener" data-wa-origen="${o.tipo === "pastel" ? "cotizador" : "bandeja"}"><i class="fa fa-whatsapp"></i> Prefiero pedir por WhatsApp</a>` : ""}
        </form>
      </div>
    </div>`;
}

/** Abre el formulario. o: { tipo: "rebanadas", items:[{clave,nombre,precio,cantidad}], whatsappHref, alTerminar }
 *  o { tipo: "pastel", fecha, cotizacion:{resumen,…}, precioReferencia, whatsappHref, alCambiarFecha } */
async function abrir(o) {
  cerrar();
  await cargarEstilos();
  const capa = document.createElement("div");
  capa.className = "pedido-overlay";
  capa.innerHTML = html(o);
  document.body.appendChild(capa);
  if (typeof window.lockBodyScroll === "function") window.lockBodyScroll();
  const panel = capa.querySelector(".pedido-panel");
  const form = capa.querySelector("#pedidoForm");
  const estado = { o, ev: {}, fecha: o.tipo === "pastel" ? o.fecha : null, token: null, zonas: [], whatsapp: numeroWa(window.WHATSAPP_NUMERO), metodosPago: "" };
  const tecla = (e) => {
    if (e.key === "Escape") { e.stopPropagation(); cerrar(); }
    if (e.key === "Tab") { // el foco no sale del formulario
      const f = [...panel.querySelectorAll("button, a[href], input, select, textarea, iframe")].filter((x) => !x.disabled && x.offsetParent !== null);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  };
  abierto = { capa, previo: document.activeElement, widget: null, tecla };
  document.addEventListener("keydown", tecla, true);
  panel.focus({ preventScroll: true });

  capa.addEventListener("click", (e) => {
    if (e.target === capa) return cerrar();
    const b = e.target.closest("[data-accion-pedido]");
    if (!b) return;
    if (b.dataset.accionPedido === "cerrar") cerrar();
    if (b.dataset.accionPedido === "cambiar-fecha") { cerrar(); if (o.alCambiarFecha) o.alCambiarFecha(); }
  });

  // Datos: ajustes (WhatsApp), zonas de entrega y reglas de los días
  const dias = o.tipo === "pastel" ? [o.fecha] : [hoyMx(), sumarDias(hoyMx(), 1)];
  const [ajustes, zonas, ...evaluaciones] = await Promise.all([
    rest("ajustes?select=whatsapp,metodos_pago&id=eq.1"),
    rest("zonas_entrega?select=id,nombre,costo&order=orden.asc,nombre.asc"),
    ...dias.map((d) => rest("rpc/evaluar_fecha", { metodo: "POST", cuerpo: { p_tipo: o.tipo, p_fecha: d } })),
  ]);
  if (!abierto || abierto.capa !== capa) return; // se cerró mientras cargaba
  if (Array.isArray(ajustes) && ajustes[0]) {
    estado.whatsapp = numeroWa(ajustes[0].whatsapp);
    estado.metodosPago = textoMetodosPago(ajustes[0].metodos_pago);
  }
  estado.zonas = Array.isArray(zonas) ? zonas : [];
  dias.forEach((d, i) => { estado.ev[d] = evaluaciones[i] || null; });
  if (evaluaciones.some((x) => !x)) return mostrarError(form, "No pudimos cargar los horarios. Revisa tu conexión o pide por WhatsApp.");

  const zonaSel = form.querySelector("#pedidoZona");
  zonaSel.insertAdjacentHTML("beforeend", estado.zonas.map((z) => `<option value="${esc(z.id)}">${esc(z.nombre)} — ${Number(z.costo) ? `envío ${dinero(z.costo)}` : "envío sin costo"}</option>`).join("") +
    `<option value="otra">Mi colonia no está</option>`);

  if (o.tipo === "rebanadas") {
    const caja = form.querySelector("#pedidoDias");
    caja.innerHTML = dias.map((d, i) => {
      const ev = estado.ev[d];
      const etiqueta = `${i === 0 ? "Hoy" : "Mañana"}, ${etiquetaLarga(d).replace(/ de \d{4}$/, "")}`;
      return `<label class="pedido-opcion${ev.permitido ? "" : " no-disponible"}"><input type="radio" name="fecha" value="${d}" ${ev.permitido ? "" : "disabled"}>
        <span>${esc(etiqueta)}${ev.permitido ? "" : `<small>${esc(MOTIVOS[ev.motivo] || "No disponible")}</small>`}</span></label>`;
    }).join("");
    const primero = caja.querySelector("input:not([disabled])");
    if (primero) { primero.checked = true; elegirDia(form, estado, primero.value); }
    else mostrarError(form, "Por hoy y mañana ya no podemos tomar pedidos de rebanadas. Escríbenos por WhatsApp.");
  } else if (!estado.ev[o.fecha].permitido) {
    mostrarError(form, `Ese día ya no está disponible (${(MOTIVOS[estado.ev[o.fecha].motivo] || "sin disponibilidad").toLowerCase()}). Toca “Cambiar” para elegir otra fecha.`);
  } else {
    elegirDia(form, estado, o.fecha);
  }

  form.addEventListener("change", (e) => {
    if (e.target.name === "fecha") elegirDia(form, estado, e.target.value);
    if (e.target.name === "entrega" || e.target.name === "zona_id") actualizarEntrega(form, estado);
    quitarErrorCampo(form, e.target.name);
    revisarBoton(form, estado);
  });
  form.addEventListener("input", (e) => {
    const el = e.target;
    if (el.name === "telefono") { // solo números, espacios, guiones, paréntesis y +52
      const limpio = filtrarTelefono(el.value);
      if (limpio !== el.value) el.value = limpio;
    }
    const cont = form.querySelector(`[data-contador="${el.name}"]`);
    if (cont) cont.textContent = contador(el.value, Number(el.maxLength));
    quitarErrorCampo(form, el.name);
    revisarBoton(form, estado);
  });
  revisarBoton(form, estado);
  form.addEventListener("submit", (e) => { e.preventDefault(); enviar(form, estado); });

  // Turnstile (anti-robots). Sin clave, no se puede enviar desde la web: queda WhatsApp.
  const clave = meta("cdc-turnstile");
  if (!clave) return mostrarError(form, "Por ahora envía tu pedido por WhatsApp.");
  try {
    const ts = await cargarTurnstile();
    if (!abierto || abierto.capa !== capa) return;
    abierto.widget = ts.render(form.querySelector("#pedidoTurnstile"), {
      sitekey: clave, language: "es", theme: "light",
      callback: (t) => { estado.token = t; revisarBoton(form, estado); },
      "expired-callback": () => { estado.token = null; revisarBoton(form, estado); },
      "error-callback": () => { estado.token = null; revisarBoton(form, estado); },
    });
  } catch (err) {
    mostrarError(form, "No se pudo cargar la verificación. Revisa tu conexión o pide por WhatsApp.");
  }
}

function elegirDia(form, estado, fecha) {
  estado.fecha = fecha;
  const ev = estado.ev[fecha];
  const caja = form.querySelector("#pedidoFranjas");
  caja.innerHTML = ev && ev.permitido ? ev.franjas.map((f, i) => `<label class="pedido-opcion corta"><input type="radio" name="franja" value="${esc(f)}" ${i === 0 ? "checked" : ""}><span>${esc(f.replace("-", " a "))}</span></label>`).join("") : "";
  const dom = form.querySelector("#pedidoOpcionDomicilio");
  const permitido = !!(ev && ev.domicilio);
  dom.querySelector("input").disabled = !permitido;
  dom.classList.toggle("no-disponible", !permitido);
  if (!permitido) form.querySelector('input[name="entrega"][value="recoger"]').checked = true;
  actualizarEntrega(form, estado);
}

function actualizarEntrega(form, estado) {
  const ev = estado.ev[estado.fecha] || {};
  const domicilio = form.entrega.value === "domicilio";
  form.querySelector("#pedidoDomicilio").hidden = !domicilio;
  const otra = form.zona_id.value === "otra";
  form.querySelector("#pedidoCampoColonia").hidden = !(domicilio && otra);
  if (estado.o.tipo === "pastel") {
    // Indicaciones de entrega: solo a domicilio; al pasar a "recoger" se ocultan y se borran
    form.querySelector("#pedidoCampoNotas").hidden = !domicilio;
    if (!domicilio && form.notas.value) {
      form.notas.value = "";
      const cont = form.querySelector('[data-contador="notas"]');
      if (cont) cont.textContent = contador("", LIMITES.notas);
    }
    if (!domicilio) quitarErrorCampo(form, "notas");
  }
  const zona = estado.zonas.find((z) => z.id === form.zona_id.value);
  const nota = form.querySelector("#pedidoNotaEntrega");
  if (!domicilio) nota.textContent = ev.domicilio === false ? "Ese día no hay entrega a domicilio. Te compartimos la ubicación por WhatsApp al confirmar." : "Te compartimos la ubicación por WhatsApp al confirmar tu pedido.";
  else nota.textContent = otra ? "Te diremos el costo del envío por WhatsApp." : zona ? (Number(zona.costo) ? `Envío: ${dinero(zona.costo)}` : "Envío sin costo.") : "Elige tu colonia para ver el costo del envío.";
  // Total con envío (rebanadas)
  const total = form.closest(".pedido-panel").querySelector("[data-total-base]");
  if (total) {
    const base = Number(total.dataset.totalBase);
    const envio = domicilio && zona ? Number(zona.costo) : 0;
    total.textContent = `${dinero(base + envio)}${domicilio && otra ? " + envío" : ""}`;
  }
}

// Lo que falta, en palabras del cliente (orden del formulario)
const NOMBRES_CAMPOS = {
  items: "tu bandeja", fecha: "el día", franja: "el horario", entrega: "la entrega", zona_id: "tu colonia", colonia: "tu colonia",
  direccion: "la dirección", nombre: "tu nombre", telefono: "tu WhatsApp", correo: "un correo válido", notas: "notas más cortas",
  cotizacion: "los datos del pastel", aviso_privacidad: "aceptar el aviso de privacidad", verificacion: "la verificación de seguridad",
};

/** Lo pendiente para poder enviar: errores de validación y, si falta, la verificación de seguridad. */
function pendientes(form, estado) {
  const { errores } = validar(form, estado);
  const conFotos = estado.o.tipo === "pastel" && !!(estado.o.fotos && estado.o.fotos.length);
  const fotosListas = conFotos && estado.subida && Date.now() < estado.subida.vence;
  if (!estado.token && !fotosListas && meta("cdc-turnstile")) errores.verificacion = "Espera a que termine la verificación de seguridad.";
  return errores;
}

/** "Enviar pedido": activo solo cuando todo está listo; debajo, "Completa: …" con lo que falta. */
function revisarBoton(form, estado) {
  const boton = form.querySelector("#pedidoEnviar");
  if (!boton || estado.enviando) return;
  pintarPendientes(boton, form.querySelector("#pedidoFaltan"), faltanDe(pendientes(form, estado), NOMBRES_CAMPOS));
}

/** Aviso general (arriba de "Enviar pedido"): lo que no es de un campo en particular. */
function mostrarError(form, texto) {
  const p = form.querySelector("#pedidoError");
  p.textContent = texto;
  p.hidden = !texto;
  if (texto && !form.querySelector('[aria-invalid="true"]')) p.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

// ---------------------------------------------------------------------------- Errores junto a cada campo
/** Primer control de un campo (en grupos de radios, el primero). */
function controlDe(form, campo) {
  const c = form.elements[campo];
  if (!c) return null;
  return c.length && !c.tagName ? c[0] : c;
}

/** Muestra el mensaje bajo el campo (sin tocar lo que escribió el cliente). Devuelve false si el campo no está en el formulario. */
function errorCampo(form, campo, texto) {
  const el = controlDe(form, campo);
  if (!el) return false;
  const caja = el.closest(".pedido-campo, .pedido-aviso") || el.parentElement;
  const id = `pedidoError-${campo}`;
  let p = form.querySelector(`#${id}`);
  if (!p) {
    p = document.createElement("p");
    p.className = "pedido-error-campo";
    p.id = id;
    if (caja.classList.contains("pedido-aviso")) caja.after(p); // la casilla va en fila: el mensaje, debajo
    else caja.appendChild(p);
  }
  p.textContent = texto;
  const grupo = form.elements[campo];
  (grupo.length && !grupo.tagName ? [...grupo] : [el]).forEach((x) => {
    x.setAttribute("aria-invalid", "true");
    x.setAttribute("aria-describedby", [id, x.getAttribute("aria-describedby")].filter((v, i, a) => v && a.indexOf(v) === i).join(" "));
  });
  return true;
}

function quitarErrorCampo(form, campo) {
  if (!campo) return;
  const p = form.querySelector(`#pedidoError-${campo}`);
  if (p) p.remove();
  const grupo = form.elements[campo];
  if (!grupo) return;
  (grupo.length && !grupo.tagName ? [...grupo] : [grupo]).forEach((x) => {
    x.removeAttribute("aria-invalid");
    const resto = (x.getAttribute("aria-describedby") || "").split(" ").filter((v) => v && v !== `pedidoError-${campo}`).join(" ");
    if (resto) x.setAttribute("aria-describedby", resto); else x.removeAttribute("aria-describedby");
  });
}

/**
 * Marca todos los errores ({ campo: mensaje }) y enfoca el primero del formulario.
 * Los que no tienen campo aquí (p. ej. dedicatoria, que está en el diseñador) van en el aviso general.
 */
function marcarErrores(form, errores) {
  form.querySelectorAll(".pedido-error-campo").forEach((p) => quitarErrorCampo(form, p.id.replace("pedidoError-", "")));
  const generales = [];
  for (const [campo, texto] of Object.entries(errores)) if (!errorCampo(form, campo, texto)) generales.push(texto);
  mostrarError(form, generales.join(" "));
  const primero = form.querySelector('[aria-invalid="true"]');
  if (primero) {
    primero.focus({ preventScroll: true });
    primero.scrollIntoView({ block: "center", behavior: "smooth" });
  }
}

/** Valida con las reglas compartidas. Devuelve { datos (limpios), errores }. */
function validar(form, estado) {
  const { o } = estado;
  const v = (n) => (form.elements[n] ? form.elements[n].value : "");
  const franja = form.querySelector('input[name="franja"]:checked');
  const r = validarPedido({
    tipo: o.tipo, fecha: estado.fecha, franja: franja ? franja.value : "", entrega: v("entrega"),
    zona_id: v("zona_id"), colonia: v("colonia"), direccion: v("direccion"), nombre: v("nombre"), telefono: v("telefono"),
    correo: v("correo"), notas: v("notas"), aviso_privacidad: form.aviso_privacidad.checked,
    items: o.tipo === "rebanadas" ? o.items.map((i) => ({ clave: i.clave, cantidad: i.cantidad })) : undefined,
    cotizacion: o.tipo === "pastel" ? o.cotizacion : undefined,
  });
  if (r.errores.dedicatoria || r.errores.cambios) {
    // Están en el diseñador: se avisa aquí con "Cambiar" para regresar
    r.errores.cotizacion = "Revisa la dedicatoria o los cambios de tu pastel en el diseñador.";
    delete r.errores.dedicatoria; delete r.errores.cambios;
  }
  return r;
}

/** Pide las URLs firmadas (/api/referencias) y sube las fotos. Devuelve { subida, rutas, pase, vence }. */
async function subirFotos(fotos, token, progreso) {
  const fallo = "No pudimos subir tus fotos. Revisa tu conexión e intenta de nuevo, o mándalas por WhatsApp.";
  let r, d;
  try {
    r = await fetch("/api/referencias", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ turnstile: token, archivos: fotos.map((f) => ({ tipo: f.tipo, tamano: f.blob.size })) }),
    });
    d = await r.json();
  } catch (e) { throw new Error(fallo); }
  if (!r.ok || !d || !d.ok) throw new Error((d && d.mensaje) || fallo);
  for (let i = 0; i < fotos.length; i++) {
    progreso(i + 1, fotos.length);
    let s;
    try {
      s = await fetch(d.fotos[i].url, { method: "PUT", headers: { "Content-Type": fotos[i].tipo, "x-upsert": "false" }, body: fotos[i].blob, signal: AbortSignal.timeout(90000) });
    } catch (e) { throw new Error(fallo); }
    if (!s.ok) throw new Error(fallo);
  }
  return { subida: d.subida, rutas: d.fotos.map((f) => f.ruta), pase: d.pase, vence: Date.now() + 18 * 60 * 1000 };
}

async function enviar(form, estado) {
  const { o } = estado;
  if (estado.enviando) return; // sin doble envío
  const { datos, errores } = validar(form, estado);
  if (Object.keys(errores).length) return marcarErrores(form, errores);
  const conFotos = o.tipo === "pastel" && !!(o.fotos && o.fotos.length);
  const fotosListas = conFotos && estado.subida && Date.now() < estado.subida.vence;
  if (!estado.token && !fotosListas) {
    const ts = form.querySelector("#pedidoTurnstile");
    if (ts) ts.scrollIntoView({ block: "center", behavior: "smooth" });
    return mostrarError(form, "Espera un momento a que termine la verificación de seguridad (abajo) y vuelve a tocar “Enviar pedido”.");
  }
  mostrarError(form, "");
  const boton = form.querySelector("#pedidoEnviar");
  estado.enviando = true;
  const soltar = ocupar(boton, "Enviando…");
  const reintentar = (texto, campo, errs) => {
    soltar();
    estado.enviando = false;
    // El token de Turnstile solo sirve una vez
    estado.token = null;
    if (window.turnstile && abierto && abierto.widget !== null) window.turnstile.reset(abierto.widget);
    revisarBoton(form, estado);
    if (errs && Object.keys(errs).length) return marcarErrores(form, errs);
    if (campo && errorCampo(form, campo, texto)) return marcarErrores(form, { [campo]: texto });
    return mostrarError(form, texto);
  };
  if (conFotos && !fotosListas) {
    try {
      estado.subida = await subirFotos(o.fotos, estado.token, (i, n) => soltar.texto(n > 1 ? `Subiendo foto ${i} de ${n}…` : "Subiendo tu foto…"));
    } catch (e) {
      estado.subida = null;
      return reintentar(e.message);
    }
    estado.token = null; // ya se usó; el pedido va con el pase
    soltar.texto("Enviando…");
  }
  // Se envían los datos ya limpios (el servidor vuelve a validar con las mismas reglas)
  const cuerpo = {
    tipo: o.tipo, fecha: datos.fecha, franja: datos.franja,
    entrega: datos.entrega, zona_id: datos.zona_id, colonia: datos.colonia, direccion: datos.direccion,
    nombre: datos.nombre, telefono: datos.telefono, correo: datos.correo, notas: datos.notas,
    aviso_privacidad: form.aviso_privacidad.checked, turnstile: estado.token,
    items: o.tipo === "rebanadas" ? datos.items : undefined,
    cotizacion: o.tipo === "pastel" ? datos.cotizacion : undefined,
    precio_referencia: o.tipo === "pastel" ? o.precioReferencia || undefined : undefined,
    diseno: o.tipo === "pastel" && o.diseno ? o.diseno.ref : undefined,
    referencias: conFotos && estado.subida ? { subida: estado.subida.subida, rutas: estado.subida.rutas } : undefined,
    pase: conFotos && estado.subida ? estado.subida.pase : undefined,
  };
  if (cuerpo.referencias) delete cuerpo.turnstile;
  let r, d;
  try {
    r = await fetch("/api/pedido", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
    d = await r.json();
  } catch (e) {
    d = { ok: false, mensaje: "No pudimos enviar tu pedido. Revisa tu conexión e intenta de nuevo." };
  }
  if (!d || !d.ok) {
    if (d && d.codigo === "fotos_invalidas") estado.subida = null; // en el reintento se vuelven a subir
    let texto = (d && d.mensaje) || "No pudimos enviar tu pedido. Intenta de nuevo.";
    if (d && d.clave && o.items) {
      const it = o.items.find((i) => i.clave === d.clave);
      if (it) texto = `Ya no nos alcanzan las piezas de ${it.nombre}. Quita algunas de tu bandeja e intenta de nuevo.`;
    }
    return reintentar(texto, d && d.campo, d && d.errores);
  }
  if (typeof window.gtag === "function") window.gtag("event", "pedido_web", { tipo: o.tipo });
  if (o.alTerminar) o.alTerminar(d);
  confirmar(estado, cuerpo, d);
}

function confirmar(estado, cuerpo, d) {
  const { o } = estado;
  const dia = etiquetaLarga(cuerpo.fecha).replace(/ de \d{4}$/, "");
  const horario = cuerpo.franja.replace("-", " a ");
  const que = o.tipo === "rebanadas" ? o.items.map((i) => `${i.cantidad}x ${i.nombre}`).join(", ") : o.cotizacion.resumen;
  const fotos = Number(d.fotos) || 0;
  const extras = [
    o.tipo === "pastel" && o.diseno ? `Diseño del catálogo: ${urlPublica(o.diseno.url)}` : "",
    fotos ? `Envié ${fotos} foto${fotos === 1 ? "" : "s"} de referencia.` : "",
  ].filter(Boolean).join(" ");
  const mensaje = `¡Hola, Corazón de Coco! Acabo de hacer el pedido ${d.folio} en su página: ${que}. ${extras ? `${extras} ` : ""}` +
    `Para el ${dia}, de ${horario}, ${cuerpo.entrega === "domicilio" ? "a domicilio" : "paso a recogerlo"}. ¿Me lo confirman, por favor? ¡Gracias!`;
  const wa = `https://wa.me/${estado.whatsapp}?text=${encodeURIComponent(mensaje)}`;
  const cuerpoHtml = abierto && abierto.capa.querySelector("#pedidoCuerpo");
  if (!cuerpoHtml) return;
  abierto.capa.querySelector("#pedidoTitulo").textContent = "¡Recibimos tu pedido!";
  cuerpoHtml.innerHTML = `
    <div class="pedido-confirmacion">
      <div class="pedido-confirmacion-icono" aria-hidden="true"><i class="fa fa-check-circle"></i></div>
      <p class="pedido-folio-etiqueta">Tu folio</p>
      <p class="pedido-folio">${esc(d.folio)}</p>
      <p>${o.tipo === "rebanadas"
        ? `Revisamos que tengamos todo y <strong>te confirmamos por WhatsApp</strong>. Pedido para el ${esc(dia)}, de ${esc(horario)}.`
        : `Te apartamos el <strong>${esc(dia)}</strong> por 24 horas. Confírmalo por WhatsApp para enviarte el precio final y los datos del anticipo.`}</p>
      ${fotos ? `<p class="pedido-nota"><i class="fa fa-camera"></i> Recibimos ${fotos === 1 ? "tu foto" : `tus ${fotos} fotos`} de referencia.</p>` : ""}
      ${d.envio_por_cotizar ? "<p class=\"pedido-nota\">El costo del envío te lo decimos por WhatsApp.</p>" : ""}
      ${estado.metodosPago ? `<p class="pedido-nota pedido-metodos-pago"><i class="fa fa-credit-card"></i> Aceptamos: ${esc(estado.metodosPago)}.</p>` : ""}
      <a class="pedido-enviar pedido-wa" href="${esc(wa)}" target="_blank" rel="noopener" data-wa-origen="pedido-web"><i class="fa fa-whatsapp"></i> Confirmar ahora por WhatsApp</a>
      <a class="pedido-alterno" href="${esc(d.seguimiento)}">Ver el estado de mi pedido</a>
      <p class="pedido-nota">${cuerpo.correo ? "Te mandamos este enlace a tu correo; guárdalo para consultar tu pedido cuando quieras." : "Guarda este enlace para consultar tu pedido cuando quieras."}</p>
      <button type="button" class="pedido-enlace" data-accion-pedido="cerrar">Cerrar</button>
    </div>`;
  abierto.capa.querySelector(".pedido-panel").focus({ preventScroll: true });
}

window.cdcPedido = { abrir, cerrar };
