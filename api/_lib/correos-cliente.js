// Correos al cliente (solo si dejó su correo, que es opcional): Resend, remitente no-reply@corazondcoco.com.
//
// Solo cuatro avisos:
//   recibido   — al crear el pedido en la web (folio, resumen y enlace de seguimiento)
//   confirmado — rebanadas: confirmado (total). Pastel: aceptado (total, anticipo y datos de pago) y,
//                al recibir el anticipo, confirmado (total, anticipo y lo que resta)
//   listo      — "ya puedes pasar por él" o "va en camino"
//   cancelado  — cancelado o no aceptado, con el motivo si la dueña lo escribió
//
// - Nunca llevan fotos (ni las del cliente ni las del catálogo): solo texto.
// - Todo lo que viene del pedido se escapa antes de ponerlo en el HTML.
// - Solo Production manda correos de verdad. En Preview y en local (dev) es modo prueba: se registra en el log
//   el tipo de correo y el folio, sin el correo, el nombre ni otros datos del cliente.
// - Nunca se registran datos personales: en los errores solo va el código de estado.
const { sb } = require("./supabase");

const REMITENTE = "Corazón de Coco <no-reply@corazondcoco.com>";
const LIMITE_MS = 8000;
const SITIO = "https://www.corazondcoco.com";

/** Estado del pedido → correo que le toca (los demás estados no mandan correo). */
const CORREO_POR_ESTADO = {
  esperando_anticipo: "aceptado",
  confirmado: "confirmado",
  listo: "listo",
  cancelado: "cancelado",
  rechazado: "rechazado",
};

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const conLimite = (p, ms = LIMITE_MS) => Promise.race([p, new Promise((_, mal) => setTimeout(() => mal(new Error("tiempo agotado")), ms))]);

/** Dirección del sitio para los enlaces (producción o el Preview en curso). */
function sitio() {
  if (process.env.VERCEL_ENV === "production" || !process.env.VERCEL_URL) return SITIO;
  return `https://${process.env.VERCEL_URL}`;
}

// ----------------------------------------------------------------------------- Formatos
const dinero = (n) => {
  const v = Number(n);
  return `$${v.toLocaleString("es-MX", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
};
const fechaTexto = (iso) => {
  const [y, m, d] = String(iso || "").split("-").map(Number);
  if (!y || !m || !d) return "";
  return new Intl.DateTimeFormat("es-MX", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
};
const horarioDe = (p) => (p.franja ? `de ${p.franja.replace("-", " a ")}` : p.hora ? `a las ${String(p.hora).slice(0, 5)}` : "");
const primerNombre = (c) => String(c || "").trim().split(/\s+/)[0] || "";
const cuandoDe = (p) => [fechaTexto(p.fecha), horarioDe(p)].filter(Boolean).join(", ");
const entregaDe = (p) => {
  if (p.entrega !== "domicilio") return "Pasas a recogerlo";
  const donde = `A domicilio${p.colonia ? ` en ${p.colonia}` : ""}`;
  if (p.envio_por_cotizar) return `${donde} (el costo del envío te lo confirmamos)`;
  return p.costo_envio != null && Number(p.costo_envio) > 0 ? `${donde} (envío ${dinero(p.costo_envio)})` : donde;
};
const quePidio = (p) => (p.tipo === "rebanadas" && p.items && p.items.length
  ? p.items.map((i) => `${i.cantidad} × ${i.nombre}`).join(", ")
  : p.descripcion || "Pastel personalizado");
const seguimientoDe = (p) => (p.token_seguimiento ? `${sitio()}/pedido/${p.token_seguimiento}` : "");
const whatsappDe = (cfg) => {
  const n = String((cfg && cfg.whatsapp) || "").replace(/\D/g, "");
  return n ? `https://wa.me/${n.length === 10 ? `52${n}` : n}` : "";
};

// ----------------------------------------------------------------------------- Plantilla con la marca
const FUENTE = "font-family:'Outfit','Segoe UI',Arial,sans-serif;";
// El folio (CC-0042) no se parte entre dos líneas
const sinCortes = (t) => esc(t).replace(/CC-\d+/g, (f) => `<span style="white-space:nowrap">${f}</span>`);
const parrafoHtml = (t) => `<p style="margin:0 0 10px 0; font-size:16px; line-height:1.6; color:#445973; text-align:center;">${sinCortes(t)}</p>`;

/**
 * Correo con el estilo del de "recuperar contraseña" (supabase/templates/recuperar-contrasena.html).
 * c: { previa, titulo, parrafos: [], filas: [[etiqueta, valor]], caja: { titulo, texto }, boton: { texto, url }, despues: [] }
 */
function html(c, cfg) {
  const wa = whatsappDe(cfg);
  const filas = (c.filas || []).filter(([, v]) => v !== "" && v != null);
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>${esc(c.titulo)} · Corazón de Coco</title>
</head>
<body style="margin:0; padding:0; background-color:#fcf9f5;">
  <div style="display:none; max-height:0; overflow:hidden; opacity:0;">${esc(c.previa)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#fcf9f5;">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px; background-color:#ffffff; border:1px solid #f0dbcf; border-radius:20px;">
          <tr>
            <td align="center" style="padding:32px 28px 8px 28px;">
              <div style="font-size:40px; line-height:1; color:#e8c4b0;">&#9829;</div>
              <div style="margin-top:6px; font-family:'Dancing Script','Brush Script MT',Georgia,'Times New Roman',serif; font-style:italic; font-size:30px; font-weight:700; color:#2E4057;">Corazón de Coco</div>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 32px 4px 32px; ${FUENTE} color:#2E4057;">
              <h1 style="margin:0 0 12px 0; font-size:22px; line-height:1.3; font-weight:700; text-align:center;">${esc(c.titulo)}</h1>
              ${(c.parrafos || []).filter(Boolean).map(parrafoHtml).join("\n              ")}
            </td>
          </tr>${filas.length ? `
          <tr>
            <td style="padding:8px 32px 4px 32px; ${FUENTE}">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #f0dbcf;">
                ${filas.map(([k, v]) => `<tr>
                  <td valign="top" style="padding:10px 10px 10px 0; border-bottom:1px solid #f0dbcf; font-size:14px; line-height:1.5; color:#5f6b7a; white-space:nowrap;">${esc(k)}</td>
                  <td valign="top" style="padding:10px 0; border-bottom:1px solid #f0dbcf; font-size:15px; line-height:1.5; color:#2E4057; font-weight:700; text-align:right;">${esc(v)}</td>
                </tr>`).join("\n                ")}
              </table>
            </td>
          </tr>` : ""}${c.caja ? `
          <tr>
            <td style="padding:16px 32px 4px 32px; ${FUENTE}">
              <div style="background-color:#fde7eb; border-radius:14px; padding:14px 16px;">
                <p style="margin:0 0 6px 0; font-size:14px; line-height:1.5; font-weight:700; color:#2E4057;">${esc(c.caja.titulo)}</p>
                <p style="margin:0; font-size:15px; line-height:1.6; color:#2E4057;">${esc(c.caja.texto).replace(/\r?\n/g, "<br>")}</p>
              </div>
            </td>
          </tr>` : ""}${c.boton && c.boton.url ? `
          <tr>
            <td align="center" style="padding:20px 32px 4px 32px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td align="center" style="border-radius:999px; background-color:#2E4057;">
                    <a href="${esc(c.boton.url)}" style="display:inline-block; padding:15px 34px; ${FUENTE} font-size:17px; font-weight:700; color:#ffffff; text-decoration:none; border-radius:999px;">${esc(c.boton.texto)}</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>` : ""}
          <tr>
            <td style="padding:16px 32px 28px 32px; ${FUENTE}">
              ${(c.despues || []).filter(Boolean).map((t) => `<p style="margin:0 0 8px 0; font-size:14px; line-height:1.6; color:#445973; text-align:center;">${esc(t)}</p>`).join("\n              ")}
              ${wa ? `<p style="margin:0; font-size:14px; line-height:1.6; color:#445973; text-align:center;">¿Dudas? <a href="${esc(wa)}" style="color:#2E4057; font-weight:700;">Escríbenos por WhatsApp</a>.</p>` : ""}
            </td>
          </tr>
        </table>
        <p style="max-width:480px; margin:18px auto 0 auto; ${FUENTE} font-size:12px; line-height:1.6; color:#5f6b7a; text-align:center;">
          Corazón de Coco · Repostería en Cosamaloapan, Veracruz<br>
          Te escribimos porque dejaste este correo en tu pedido. Solo lo usamos para avisarte cómo va.
          <a href="${SITIO}/aviso-de-privacidad" style="color:#5f6b7a;">Aviso de privacidad</a>
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/** Versión en texto (para lectores de correo sin HTML). */
function texto(c, cfg) {
  const wa = whatsappDe(cfg);
  return [
    c.titulo, "",
    ...(c.parrafos || []).filter(Boolean),
    ...((c.filas || []).filter(([, v]) => v !== "" && v != null).length ? ["", ...c.filas.filter(([, v]) => v !== "" && v != null).map(([k, v]) => `${k}: ${v}`)] : []),
    ...(c.caja ? ["", `${c.caja.titulo}:`, c.caja.texto] : []),
    ...(c.boton && c.boton.url ? ["", `${c.boton.texto}: ${c.boton.url}`] : []),
    ...((c.despues || []).filter(Boolean).length ? ["", ...c.despues.filter(Boolean)] : []),
    ...(wa ? ["", `¿Dudas? Escríbenos por WhatsApp: ${wa}`] : []),
    "", "Corazón de Coco · Repostería en Cosamaloapan, Veracruz",
    `Aviso de privacidad: ${SITIO}/aviso-de-privacidad`,
  ].join("\n");
}

// ----------------------------------------------------------------------------- Contenido de cada correo
/**
 * Arma un correo. clave: recibido | aceptado | confirmado | listo | cancelado | rechazado.
 * p: pedido (folio, tipo, cliente, fecha, franja/hora, entrega, colonia, costo_envio, envio_por_cotizar, total, anticipo,
 *    precio_referencia, descripcion, items, motivo_rechazo, token_seguimiento). cfg: { anticipo_porcentaje, whatsapp, datos_anticipo }.
 * Devuelve { asunto, html, texto }.
 */
function armarCorreo(clave, p, cfg = {}) {
  const nombre = primerNombre(p.cliente);
  const hola = nombre ? `Hola ${nombre},` : "Hola,";
  const pastel = p.tipo === "pastel";
  const seguimiento = { texto: "Ver mi pedido", url: seguimientoDe(p) };
  const total = p.total != null ? Number(p.total) : null;
  const anticipo = p.anticipo != null ? Number(p.anticipo)
    : total != null && cfg.anticipo_porcentaje != null ? Math.round((total * Number(cfg.anticipo_porcentaje)) / 100) : null;
  const resta = total != null ? Math.max(0, total - Number(p.anticipo || 0)) : null;
  const motivo = p.motivo_rechazo ? { titulo: "Motivo", texto: p.motivo_rechazo } : null;
  let c;
  switch (clave) {
    case "recibido":
      c = {
        asunto: `Recibimos tu pedido ${p.folio}`,
        previa: `Tu folio es ${p.folio}. Aquí puedes ver cómo va tu pedido.`,
        titulo: "¡Recibimos tu pedido!",
        parrafos: [`${hola} gracias por tu pedido.`, pastel
          ? `Te apartamos el ${fechaTexto(p.fecha)} por 24 horas. Te confirmamos el precio final y los datos del anticipo.`
          : "Revisamos que tengamos todo y te confirmamos pronto."],
        filas: [["Folio", p.folio], ["Pedido", quePidio(p)], ["Para", cuandoDe(p)], ["Entrega", entregaDe(p)],
          pastel ? ["Precio desde", p.precio_referencia != null ? dinero(p.precio_referencia) : ""] : ["Total", total != null ? dinero(total) : ""]],
        boton: seguimiento,
        despues: ["Guarda este correo: con el botón puedes ver cómo va tu pedido cuando quieras."],
      };
      break;
    case "aceptado":
      c = {
        asunto: `Tu pastel ${p.folio} está aceptado: apártalo con tu anticipo`,
        previa: `Total ${total != null ? dinero(total) : "por confirmar"}. Para apartarlo, el anticipo es de ${anticipo != null ? dinero(anticipo) : "—"}.`,
        titulo: "¡Tenemos lugar para tu pastel!",
        parrafos: [`${hola} ya revisamos tu pedido para el ${fechaTexto(p.fecha)}.`,
          `Para apartarlo te pedimos un anticipo${cfg.anticipo_porcentaje != null ? ` del ${cfg.anticipo_porcentaje} %` : ""}. Cuando lo pagues, envíanos tu comprobante por WhatsApp.`],
        filas: [["Folio", p.folio], ["Para", cuandoDe(p)], ["Entrega", entregaDe(p)], ["Total", total != null ? dinero(total) : "Por confirmar"],
          ["Anticipo", anticipo != null ? dinero(anticipo) : ""]],
        caja: { titulo: "Datos para el pago", texto: String(cfg.datos_anticipo || "").trim() || "Te los compartimos por WhatsApp." },
        boton: seguimiento,
      };
      break;
    case "confirmado":
      c = pastel ? {
        asunto: `Tu pedido ${p.folio} está confirmado`,
        previa: `Recibimos tu anticipo. Tu pastel para el ${fechaTexto(p.fecha)} está confirmado.`,
        titulo: "¡Tu pastel está confirmado!",
        parrafos: [`${hola} recibimos tu anticipo${p.anticipo != null ? ` de ${dinero(p.anticipo)}` : ""}. ¡Gracias!`],
        filas: [["Folio", p.folio], ["Para", cuandoDe(p)], ["Entrega", entregaDe(p)], ["Total", total != null ? dinero(total) : ""],
          ["Anticipo recibido", p.anticipo != null ? dinero(p.anticipo) : ""], ["Resta por pagar", resta != null ? dinero(resta) : ""]],
        boton: seguimiento,
      } : {
        asunto: `Tu pedido ${p.folio} está confirmado`,
        previa: `Tu pedido para el ${fechaTexto(p.fecha)} está confirmado.`,
        titulo: "¡Tu pedido está confirmado!",
        parrafos: [`${hola} ya tenemos todo para tu pedido.`],
        filas: [["Folio", p.folio], ["Pedido", quePidio(p)], ["Para", cuandoDe(p)], ["Entrega", entregaDe(p)], ["Total", total != null ? dinero(total) : ""]],
        boton: seguimiento,
      };
      break;
    case "listo": {
      const domicilio = p.entrega === "domicilio";
      c = {
        asunto: domicilio ? `Tu pedido ${p.folio} va en camino` : `Tu pedido ${p.folio} está listo`,
        previa: domicilio ? "Tu pedido va en camino a tu domicilio." : "Ya puedes pasar por tu pedido.",
        titulo: domicilio ? "¡Tu pedido va en camino!" : "¡Tu pedido está listo!",
        parrafos: [domicilio ? `${hola} tu pedido va en camino a tu domicilio${p.colonia ? ` en ${p.colonia}` : ""}.` : `${hola} tu pedido ya está listo: puedes pasar por él${horarioDe(p) ? ` ${horarioDe(p)}` : ""}.`],
        filas: [["Folio", p.folio], ["Pedido", quePidio(p)], resta ? ["Por pagar", dinero(resta)] : ["", ""]],
        boton: seguimiento,
      };
      break;
    }
    case "cancelado":
      c = {
        asunto: `Tu pedido ${p.folio} fue cancelado`,
        previa: `El pedido ${p.folio} quedó cancelado.`,
        titulo: "Tu pedido quedó cancelado",
        parrafos: [`${hola} tu pedido ${p.folio} para el ${fechaTexto(p.fecha)} quedó cancelado.`],
        caja: motivo,
        despues: ["Si quieres hacer otro pedido, aquí estamos."],
      };
      break;
    case "rechazado":
      c = {
        asunto: `No pudimos aceptar tu pedido ${p.folio}`,
        previa: "Esta vez no podemos atender tu pedido. ¿Te ayudamos con otra fecha?",
        titulo: "Esta vez no podemos atender tu pedido",
        parrafos: [`${hola} gracias por tu pedido ${p.folio} para el ${fechaTexto(p.fecha)}. Lo sentimos: esta vez no podemos atenderlo.`],
        caja: motivo,
        despues: ["¿Te gustaría otra fecha u otra opción? Con gusto te ayudamos."],
      };
      break;
    default:
      throw new Error(`correo desconocido: ${clave}`);
  }
  return { asunto: c.asunto, html: html(c, cfg), texto: texto(c, cfg) };
}

// ----------------------------------------------------------------------------- Envío
/** Manda el correo con Resend (solo en Production). En Preview y local: modo prueba, solo un registro sin datos personales. */
async function enviarCorreoCliente({ para, asunto, html: cuerpoHtml, texto: cuerpoTexto, clave, folio }) {
  if (process.env.VERCEL_ENV !== "production") {
    console.log(`correo-cliente (modo prueba, no se envía): ${clave} ${folio}`);
    return { prueba: true };
  }
  const llave = process.env.RESEND_API_KEY;
  if (!llave) throw new Error("falta RESEND_API_KEY");
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${llave}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: REMITENTE, to: [para], subject: asunto, html: cuerpoHtml, text: cuerpoTexto }),
    signal: AbortSignal.timeout(LIMITE_MS),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}`);
  return { enviado: true };
}

const SELECT = "id, folio, tipo, estado, cliente, correo, fecha, franja, hora, entrega, colonia, costo_envio, envio_por_cotizar, total, anticipo, " +
  "precio_referencia, descripcion, motivo_rechazo, token_seguimiento, items:pedido_items(nombre, cantidad, precio)";

/** Lee el pedido con la clave secreta (incluye el correo, que nunca sale en el seguimiento público). */
async function cargarPedido(id) {
  const r = await sb(`/rest/v1/pedidos?id=eq.${encodeURIComponent(id)}&select=${encodeURIComponent(SELECT)}`, { clave: "secreta" });
  if (!r.ok) throw new Error(`pedido ${r.status}`);
  const [p] = await r.json();
  return p || null;
}

async function cargarAjustes(conDatosPago) {
  const [a, priv] = await Promise.all([
    sb("/rest/v1/ajustes?id=eq.1&select=anticipo_porcentaje,whatsapp", { clave: "secreta" }).then((r) => (r.ok ? r.json() : [])),
    conDatosPago ? sb("/rest/v1/ajustes_privados?id=eq.1&select=datos_anticipo", { clave: "secreta" }).then((r) => (r.ok ? r.json() : [])) : [],
  ]);
  return { ...(a[0] || {}), ...(priv[0] || {}) };
}

/**
 * Avisa al cliente por correo. opciones: { clave } fuerza el correo (p. ej. "recibido"); { estado } exige que el
 * pedido siga en ese estado (si la dueña lo cambió mientras tanto, no se manda nada).
 * Devuelve { ok: true, clave, prueba } o { ok: false, motivo: no_existe | estado_cambio | sin_correo | sin_correo_para_estado }.
 * Si Resend o Supabase fallan, lanza el error (quien llama decide; el pedido y su estado ya quedaron guardados).
 */
async function avisarCliente(id, { clave: forzada, estado, enviar = enviarCorreoCliente } = {}) {
  const p = await conLimite(cargarPedido(id));
  if (!p) return { ok: false, motivo: "no_existe" };
  if (estado && p.estado !== estado) return { ok: false, motivo: "estado_cambio" };
  if (!p.correo) return { ok: false, motivo: "sin_correo" };
  const clave = forzada || CORREO_POR_ESTADO[p.estado];
  if (!clave) return { ok: false, motivo: "sin_correo_para_estado" };
  const cfg = await conLimite(cargarAjustes(clave === "aceptado"));
  const correo = armarCorreo(clave, p, cfg);
  const r = await conLimite(enviar({ para: p.correo, ...correo, clave, folio: p.folio }));
  return { ok: true, clave, prueba: !!(r && r.prueba) };
}

module.exports = { CORREO_POR_ESTADO, armarCorreo, enviarCorreoCliente, avisarCliente, cargarPedido, sitio };
