// Flujo de un pedido: qué acciones hay en cada estado, mensajes de WhatsApp (plantillas editables en
// "Mensajes y pagos") y la hoja que cambia el estado y luego ofrece el mensaje para el cliente.
//
// Nuevo → (pastel: Esperando anticipo →) Confirmado → En preparación → Listo → Entregado; o Cancelado / Rechazado.
// El mensaje se manda con un toque aparte (un enlace de WhatsApp tocado por la dueña): así el iPhone no lo bloquea
// y se puede revisar o cambiar el texto antes de enviarlo.
// Si el cliente dejó su correo, la casilla "Avisar por correo" (marcada) manda además el correo de ese estado
// con /api/correo. El estado se guarda primero: si el correo falla, el estado queda guardado y la hoja lo indica.
import { sb, q } from "./sb.js";
import { esc, dinero, fechaAmigable, numeroWhatsApp, toast, abrirHoja, ocupado, marcarErrores, controlarBoton } from "./ui.js";
import { limpiarTexto } from "../../js/comun/validacion.mjs";

export const PLANTILLAS_BASE = {
  confirmacion: "¡Hola {nombre}! Confirmamos tu pedido {folio} para el {fecha}, {horario}. {entrega} Total: {total}. Puedes ver cómo va aquí: {seguimiento}",
  anticipo: "¡Hola {nombre}! Sí tenemos lugar para tu pastel del {fecha} (pedido {folio}). El total es de {total}. Para apartarlo te pedimos un anticipo de {anticipo} ({porcentaje} %).\n\nDatos para el pago:\n{datos_pago}\n\nEnvíanos tu comprobante por aquí. Seguimiento: {seguimiento}",
  confirmado: "¡Gracias {nombre}! Recibimos tu anticipo de {anticipo}. Tu pedido {folio} para el {fecha} está confirmado. Seguimiento: {seguimiento}",
  listo: "¡Hola {nombre}! Tu pedido {folio} ya está listo. {entrega_listo}",
  entregado: "¡Gracias por tu compra, {nombre}! Esperamos que lo disfrutes mucho. Aquí estamos para tu próximo antojo.",
  rechazo: "Hola {nombre}, gracias por tu pedido {folio}. Esta vez no podemos atenderlo{motivo}. ¿Te gustaría otra fecha u otra opción? Con gusto te ayudamos.",
  cancelado: "Hola {nombre}, tu pedido {folio} quedó cancelado{motivo}. Si quieres hacer otro, aquí estamos.",
};
export const NOMBRES_PLANTILLAS = {
  confirmacion: "Rebanadas: pedido aceptado",
  anticipo: "Pastel: aceptado, falta el anticipo",
  confirmado: "Pastel: anticipo recibido",
  listo: "Pedido listo",
  entregado: "Pedido entregado",
  rechazo: "Pedido no aceptado",
  cancelado: "Pedido cancelado",
};
export const VARIABLES = {
  "{nombre}": "nombre del cliente", "{folio}": "folio (CC-0042)", "{fecha}": "día de entrega", "{horario}": "horario",
  "{entrega}": "cómo se entrega", "{entrega_listo}": "“pasa por él” o “va en camino”", "{total}": "total",
  "{anticipo}": "anticipo", "{porcentaje}": "porcentaje de anticipo", "{datos_pago}": "tus datos para el pago",
  "{seguimiento}": "enlace de seguimiento", "{motivo}": "motivo (al no aceptar o cancelar)",
};

// ----------------------------------------------------------------------------- Configuración (se lee una vez)
let config = null;
export function olvidarConfig() { config = null; }
export async function configMensajes() {
  if (config) return config;
  const [priv, aj] = await Promise.all([
    q(() => sb.from("ajustes_privados").select("datos_anticipo, plantillas_whatsapp").eq("id", 1)).then((r) => r[0] || {}),
    q(() => sb.from("ajustes").select("anticipo_porcentaje, whatsapp").eq("id", 1)).then((r) => r[0] || {}),
  ]);
  config = {
    plantillas: { ...PLANTILLAS_BASE, ...(priv.plantillas_whatsapp || {}) },
    datosPago: priv.datos_anticipo || "",
    porcentaje: aj.anticipo_porcentaje ?? 50,
  };
  return config;
}

// ----------------------------------------------------------------------------- Mensajes
export const urlSeguimiento = (p) => (p.token_seguimiento ? `${location.origin}/pedido/${p.token_seguimiento}` : "");
const horarioDe = (p) => (p.franja ? `de ${p.franja.replace("-", " a ")}` : p.hora ? `a las ${p.hora.slice(0, 5)}` : "");

export function textoMensaje(clave, p, cfg, extra = {}) {
  const total = extra.total ?? p.total;
  const anticipo = extra.anticipo ?? p.anticipo ?? (total != null ? Math.round((Number(total) * cfg.porcentaje) / 100) : null);
  const valores = {
    nombre: (p.cliente || "").split(" ")[0],
    folio: p.folio || "",
    fecha: fechaAmigable(p.fecha, { relativa: false }),
    horario: horarioDe(p),
    entrega: p.entrega === "domicilio" ? `Lo llevamos a tu domicilio${p.colonia ? ` en ${p.colonia}` : ""}${p.envio_por_cotizar ? " (el costo del envío te lo confirmamos)" : ""}.` : "Te compartimos la ubicación para que pases por él.",
    entrega_listo: p.entrega === "domicilio" ? "Va en camino a tu domicilio." : "Ya puedes pasar por él.",
    total: total != null ? dinero(total) : "por confirmar",
    anticipo: anticipo != null ? dinero(anticipo) : "",
    porcentaje: String(cfg.porcentaje),
    datos_pago: cfg.datosPago || "(te los compartimos en un momento)",
    seguimiento: urlSeguimiento(p),
    motivo: extra.motivo ? ` (${extra.motivo})` : "",
  };
  return (cfg.plantillas[clave] || PLANTILLAS_BASE[clave] || "").replace(/\{([a-z_]+)\}/g, (m, k) => (k in valores ? valores[k] : m))
    .replace(/\s+\./g, ".").replace(/[ \t]{2,}/g, " ").trim();
}

export const enlaceWa = (p, texto) => {
  const n = numeroWhatsApp(p.telefono);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(texto)}` : "";
};

// ----------------------------------------------------------------------------- Correo al cliente
/** Estados que mandan correo al cliente (mismos que api/_lib/correos-cliente.js). */
export const ESTADOS_CON_CORREO = ["esperando_anticipo", "confirmado", "listo", "cancelado", "rechazado"];
export const avisaPorCorreo = (p, estado) => !!p.correo && ESTADOS_CON_CORREO.includes(estado);

/** Casilla "Avisar por correo" (marcada por defecto). */
export const casillaCorreo = (p) => `<div class="campo casillas"><label><input type="checkbox" name="avisar_correo" checked> Avisar por correo</label>
  <span class="ayuda">Le llega a ${esc(p.correo)}.</span></div>`;

/**
 * Pide a /api/correo el correo del estado que se acaba de guardar. Nunca lanza: devuelve
 * { ok: true, prueba } o { ok: false, texto } con un mensaje para la dueña.
 */
export async function enviarCorreoEstado(id, estado) {
  const fallo = "No se pudo mandar el correo. El cambio sí se guardó; avísale por WhatsApp.";
  try {
    const { data } = await sb.auth.getSession();
    const token = data.session && data.session.access_token;
    const res = await fetch("/api/correo", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ pedido: id, estado }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok && d.ok) return { ok: true, prueba: !!d.prueba };
    if (res.status === 409) return { ok: false, texto: "No se mandó el correo: el pedido cambió de estado mientras tanto." };
    return { ok: false, texto: fallo };
  } catch {
    return { ok: false, texto: navigator.onLine ? fallo : "Sin conexión: no se mandó el correo. El cambio sí se guardó." };
  }
}

/** Texto corto del resultado del correo para la dueña. */
export const textoCorreo = (r) => (r.ok ? (r.prueba ? "Correo en modo prueba (en este sitio de prueba no se envía)." : "Le avisamos por correo.") : r.texto);

// ----------------------------------------------------------------------------- Acciones por estado
/** Acciones posibles para un pedido. pide: "total" | "anticipo" | "motivo" | null */
export function acciones(p) {
  const pastel = p.tipo === "pastel";
  switch (p.estado) {
    case "nuevo": return [
      pastel
        ? { a: "esperando_anticipo", texto: "Aceptar", icono: "check", plantilla: "anticipo", pide: "total", estilo: "verde" }
        : { a: "confirmado", texto: "Aceptar", icono: "check", plantilla: "confirmacion", estilo: "verde" },
      { a: "rechazado", texto: "No aceptar", icono: "times", plantilla: "rechazo", pide: "motivo", estilo: "peligro" },
    ];
    case "esperando_anticipo": return [
      { a: "confirmado", texto: "Anticipo recibido", icono: "check", plantilla: "confirmado", pide: "anticipo", estilo: "verde" },
      { a: "cancelado", texto: "Cancelar", icono: "times", plantilla: "cancelado", pide: "motivo", estilo: "peligro" },
    ];
    case "confirmado": return [
      { a: "en_preparacion", texto: "En preparación", icono: "birthday-cake", plantilla: null, estilo: "" },
      { a: "listo", texto: "Listo", icono: "check", plantilla: "listo", estilo: "verde" },
      { a: "cancelado", texto: "Cancelar", icono: "times", plantilla: "cancelado", pide: "motivo", estilo: "peligro" },
    ];
    case "en_preparacion": return [
      { a: "listo", texto: "Listo", icono: "check", plantilla: "listo", estilo: "verde" },
      { a: "cancelado", texto: "Cancelar", icono: "times", plantilla: "cancelado", pide: "motivo", estilo: "peligro" },
    ];
    case "listo": return [{ a: "entregado", texto: "Entregado", icono: "check", plantilla: "entregado", estilo: "verde" }];
    default: return [];
  }
}

export const botonesAcciones = (p, { chicos = true } = {}) => acciones(p).map((x) =>
  `<button type="button" class="btn ${x.estilo} ${chicos ? "chico" : ""}" data-flujo="${esc(x.a)}" data-id="${esc(p.id)}">${x.icono === "check" ? '<i class="fa fa-check"></i>' : x.icono === "times" ? '<i class="fa fa-times"></i>' : '<i class="fa fa-birthday-cake"></i>'} ${esc(x.texto)}</button>`).join("");

/**
 * Hoja para pasar un pedido al estado `accion.a`: pide lo necesario, guarda y ofrece el mensaje de WhatsApp.
 * Devuelve true si cambió el estado.
 */
export async function ejecutarAccion(p, accion) {
  const cfg = await configMensajes();
  const titulo = { esperando_anticipo: "Aceptar pastel", confirmado: accion.pide === "anticipo" ? "Anticipo recibido" : "Aceptar pedido", rechazado: "No aceptar el pedido", cancelado: "Cancelar el pedido", en_preparacion: "En preparación", listo: "Pedido listo", entregado: "Pedido entregado" }[accion.a];
  const totalSugerido = p.total ?? p.precio_referencia ?? "";
  const anticipoSugerido = p.anticipo ?? (p.total != null ? Math.round((Number(p.total) * cfg.porcentaje) / 100) : "");
  return new Promise((resolver) => {
    let cambio = false;
    const { hoja, cerrar } = abrirHoja(`
      <h2>${esc(titulo)} · ${esc(p.folio || "")}</h2>
      <p>${esc(p.cliente)} · ${esc(fechaAmigable(p.fecha))}</p>
      <form novalidate>
        ${accion.pide === "total" ? `<label class="campo"><span class="etiqueta">Total del pastel</span>
          <span class="con-prefijo"><span>$</span><input class="entrada" name="total" type="number" min="0" step="1" inputmode="numeric" value="${esc(totalSugerido)}" autofocus></span>
          <span class="ayuda">Anticipo (${cfg.porcentaje} %): <strong id="calcAnticipo"></strong></span></label>` : ""}
        ${accion.pide === "anticipo" ? `<label class="campo"><span class="etiqueta">Anticipo recibido</span>
          <span class="con-prefijo"><span>$</span><input class="entrada" name="anticipo" type="number" min="0" step="1" inputmode="numeric" value="${esc(anticipoSugerido)}" autofocus></span></label>` : ""}
        ${accion.pide === "motivo" ? `<label class="campo"><span class="etiqueta">Motivo (opcional, va en el mensaje${avisaPorCorreo(p, accion.a) ? " y en el correo" : ""})</span>
          <input class="entrada" name="motivo" maxlength="120" placeholder="Ej. ya tenemos la agenda llena ese día" autofocus></label>` : ""}
        ${accion.plantilla ? `<label class="campo"><span class="etiqueta">Mensaje para el cliente</span>
          <textarea class="entrada" name="mensaje" rows="6" data-sin-borrador></textarea>
          <span class="ayuda">Puedes cambiarlo antes de enviarlo.</span></label>` : ""}
        ${avisaPorCorreo(p, accion.a) ? casillaCorreo(p) : ""}
        <div class="botones">
          <button type="button" class="btn secundario" data-r="no">Cancelar</button>
          <button type="submit" class="btn ${accion.estilo === "peligro" ? "peligro-lleno" : ""}">${esc(accion.texto)}</button>
        </div>
      </form>`, { etiqueta: titulo, alCerrar: () => resolver(cambio) });
    const form = hoja.querySelector("form");
    const extra = () => ({
      total: form.total && form.total.value !== "" ? Number(form.total.value) : undefined,
      anticipo: form.anticipo && form.anticipo.value !== "" ? Number(form.anticipo.value) : undefined,
      motivo: form.motivo ? limpiarTexto(form.motivo.value) : undefined,
    });
    let editado = false;
    const actualizarMensaje = () => {
      if (form.total) {
        const t = Number(form.total.value);
        hoja.querySelector("#calcAnticipo").textContent = form.total.value !== "" ? dinero(Math.round((t * cfg.porcentaje) / 100)) : "—";
      }
      if (form.mensaje && !editado) form.mensaje.value = textoMensaje(accion.plantilla, p, cfg, extra());
    };
    form.addEventListener("input", (e) => { if (e.target.name === "mensaje") editado = true; else actualizarMensaje(); });
    controlarBoton(form, {
      validar: (d) => ({
        ...(accion.pide === "total" && !(d.total !== "" && Number(d.total) > 0) ? { total: "Escribe el total del pastel." } : {}),
        ...(accion.pide === "anticipo" && !(d.anticipo !== "" && Number(d.anticipo) >= 0) ? { anticipo: "Escribe cuánto recibiste." } : {}),
      }),
    });
    actualizarMensaje();
    (form.total || form.anticipo || form.motivo || form.querySelector("[type=submit]")).focus();
    hoja.querySelector('[data-r="no"]').addEventListener("click", () => cerrar());
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const x = extra();
      if (accion.pide === "total" && !(x.total > 0)) return marcarErrores(form, { total: "Escribe el total del pastel." });
      if (accion.pide === "anticipo" && !(x.anticipo >= 0)) return marcarErrores(form, { anticipo: "Escribe cuánto recibiste." });
      const cambios = { estado: accion.a, visto_en: p.visto_en || new Date().toISOString() };
      if (x.total !== undefined) cambios.total = x.total;
      if (x.anticipo !== undefined) cambios.anticipo = x.anticipo;
      if (accion.a === "rechazado" || accion.a === "cancelado") cambios.motivo_rechazo = x.motivo || null;
      const conCorreo = !!(form.avisar_correo && form.avisar_correo.checked);
      let correo = null;
      try {
        await ocupado(form.querySelector("[type=submit]"), async () => {
          await q(() => sb.from("pedidos").update(cambios).eq("id", p.id));
          cambio = true;
          // El estado ya quedó guardado; el correo va después y su resultado solo se informa
          if (conCorreo) correo = await enviarCorreoEstado(p.id, accion.a);
        });
      } catch (err) { toast(err.message, { error: true }); return; }
      Object.assign(p, cambios);
      const wa = accion.plantilla ? enlaceWa(p, form.mensaje.value) : "";
      if (!wa) {
        if (correo && !correo.ok) toast(`${titulo}: guardado. ${correo.texto}`, { error: true, duracion: 8000 });
        else toast(`Listo: ${titulo.toLowerCase()}.${correo ? ` ${textoCorreo(correo)}` : ""}`);
        cerrar();
        return;
      }
      // Segundo paso: el mensaje se manda con un toque (enlace), así el iPhone no lo bloquea
      hoja.innerHTML = `
        <h2>Listo · ${esc(p.folio || "")}</h2>
        ${correo ? `<div class="aviso ${correo.ok ? "verde" : "ambar"}" role="status" data-correo="${correo.ok ? "ok" : "fallo"}">${correo.ok ? '<i class="fa fa-envelope"></i>' : '<i class="fa fa-exclamation-triangle"></i>'}<span>${esc(textoCorreo(correo))}</span></div>` : ""}
        <p>Ahora avísale a ${esc(p.cliente.split(" ")[0])} por WhatsApp.</p>
        <div style="display:grid;gap:10px">
          <a class="btn verde" href="${esc(wa)}" target="_blank" rel="noopener" data-r="wa"><i class="fa fa-whatsapp"></i> Enviar por WhatsApp</a>
          <button type="button" class="btn secundario" data-r="cerrar">Cerrar</button>
        </div>`;
      hoja.querySelector('[data-r="wa"]').addEventListener("click", () => setTimeout(cerrar, 300));
      hoja.querySelector('[data-r="cerrar"]').addEventListener("click", () => cerrar());
      hoja.querySelector('[data-r="wa"]').focus();
    });
  });
}

/** Conecta los botones data-flujo de un contenedor. obtener(id) devuelve el pedido; alCambiar() vuelve a pintar. */
export function activarFlujo(contenedor, obtener, alCambiar) {
  contenedor.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-flujo]");
    if (!b) return;
    const p = obtener(b.dataset.id);
    const accion = p && acciones(p).find((x) => x.a === b.dataset.flujo);
    if (!accion) return;
    try {
      if (await ejecutarAccion(p, accion)) alCambiar();
    } catch (err) { toast(err.message || "Algo salió mal.", { error: true }); }
  });
}

/** Marca como vistos los pedidos nuevos que la dueña ya tuvo enfrente (para el recordatorio de 2 h). */
export async function marcarVistos(pedidos) {
  const ids = pedidos.filter((p) => p.estado === "nuevo" && !p.visto_en).map((p) => p.id);
  if (!ids.length) return;
  try { await q(() => sb.from("pedidos").update({ visto_en: new Date().toISOString() }).in("id", ids)); } catch { /* no es grave */ }
}
