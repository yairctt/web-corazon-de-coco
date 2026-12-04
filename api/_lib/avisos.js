// Avisos a la dueña: notificación push (teléfonos con el panel instalado) y correo (Resend).
// - Nunca bloquean ni hacen fallar un pedido: si algo falla, se registra el código y se sigue.
// - La notificación push solo lleva folio, tipo y fecha (sin teléfono ni dirección del cliente).
// - Las suscripciones que ya no existen (404/410) se borran solas.
// Variables: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, RESEND_API_KEY, AVISOS_EMAIL (sin ellas, ese canal se omite).
const webpush = require("web-push");
const { sb } = require("./supabase");
const { logoHtml } = require("./logo-correo");

const REMITENTE = "Corazón de Coco <no-reply@corazondcoco.com>";
const LIMITE_MS = 5000;
const conLimite = (p) => Promise.race([p, new Promise((_, mal) => setTimeout(() => mal(new Error("tiempo agotado")), LIMITE_MS))]);
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Dirección del sitio para los enlaces de los avisos (producción o el Preview en curso). */
function sitio() {
  if (process.env.VERCEL_ENV === "production" || !process.env.VERCEL_URL) return "https://www.corazondcoco.com";
  return `https://${process.env.VERCEL_URL}`;
}

/** Envía una notificación push a todas las suscripciones (o solo a las de un usuario). Devuelve cuántas se entregaron. */
async function enviarPush(datos, { usuario } = {}) {
  const { VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv, VAPID_SUBJECT: sujeto } = process.env;
  if (!pub || !priv || !sujeto) return { omitido: "sin VAPID" };
  webpush.setVapidDetails(sujeto, pub, priv);
  const filtro = usuario ? `&user_id=eq.${encodeURIComponent(usuario)}` : "";
  const r = await sb(`/rest/v1/suscripciones_push?select=id,endpoint,p256dh,auth${filtro}`, { clave: "secreta" });
  if (!r.ok) throw new Error(`suscripciones ${r.status}`);
  const subs = await r.json();
  let entregadas = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(datos), { TTL: 6 * 3600, urgency: "high" });
      entregadas++;
      await sb(`/rest/v1/suscripciones_push?id=eq.${s.id}`, { metodo: "PATCH", clave: "secreta", cuerpo: { ultimo_uso: new Date().toISOString() } }).catch(() => {});
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) {
        await sb(`/rest/v1/suscripciones_push?id=eq.${s.id}`, { metodo: "DELETE", clave: "secreta" }).catch(() => {});
      } else {
        console.error("avisos: push falló", e.statusCode || e.message);
      }
    }
  }));
  return { entregadas, total: subs.length };
}

/** Envía un correo a AVISOS_EMAIL con Resend. */
async function enviarCorreo({ asunto, html, texto }) {
  const { RESEND_API_KEY: clave, AVISOS_EMAIL: para } = process.env;
  if (!clave || !para) return { omitido: "sin Resend" };
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${clave}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: REMITENTE, to: [para], subject: asunto, html, text: texto }),
    signal: AbortSignal.timeout(LIMITE_MS),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}`);
  return { enviado: true };
}

/** Correo con el estilo de la marca. */
function correoHtml(titulo, lineas, boton) {
  return `<!doctype html><html lang="es"><body style="margin:0;background:#fcf9f5;font-family:Arial,Helvetica,sans-serif;color:#2E4057">
<div style="max-width:520px;margin:0 auto;padding:24px 16px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="padding:0 0 4px">${logoHtml()}</td></tr></table>
  <h1 style="font-size:20px;margin:16px 0 12px">${esc(titulo)}</h1>
  ${lineas.map((l) => `<p style="margin:0 0 8px;font-size:16px">${esc(l)}</p>`).join("")}
  <p style="margin:20px 0"><a href="${esc(boton.url)}" style="background:#2E4057;color:#fff;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:bold;display:inline-block">${esc(boton.texto)}</a></p>
  <p style="font-size:12px;color:#777">Aviso automático del sitio. Las notificaciones del teléfono se activan en el panel: Más → Avisos en este teléfono.</p>
</div></body></html>`;
}

const tipoTexto = (t) => (t === "pastel" ? "pastel" : "rebanadas");
const fechaTexto = (iso) => {
  const [y, m, d] = String(iso).split("-").map(Number);
  return new Intl.DateTimeFormat("es-MX", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
};

/** Aviso de pedido nuevo. p: { id, folio, tipo, fecha, franja, entrega, nombre, resumen }. */
async function avisarPedidoNuevo(p, deps = {}) {
  const push = deps.enviarPush || enviarPush, correo = deps.enviarCorreo || enviarCorreo;
  const url = `/admin/#/pedidos/${p.id}`;
  const cuando = `${fechaTexto(p.fecha)}${p.franja ? `, de ${p.franja.replace("-", " a ")}` : ""}`;
  const titulo = `Pedido nuevo ${p.folio}`;
  const resultados = await Promise.allSettled([
    conLimite(push({ titulo, cuerpo: `${p.tipo === "pastel" ? "Pastel" : "Rebanadas"} para el ${cuando}. Toca para revisarlo.`, url, etiqueta: `pedido-${p.folio}` })),
    conLimite(correo({
      asunto: `${titulo} (${tipoTexto(p.tipo)}) para el ${fechaTexto(p.fecha)}`,
      texto: `${titulo}\n${p.nombre ? `Cliente: ${p.nombre}\n` : ""}Para: ${cuando}\nEntrega: ${p.entrega === "domicilio" ? "a domicilio" : "recoge"}\n${p.resumen ? `Pedido: ${p.resumen}\n` : ""}\nRevísalo en el panel: ${sitio()}${url}`,
      html: correoHtml(titulo, [p.nombre ? `Cliente: ${p.nombre}` : "", `Para: ${cuando}`, `Entrega: ${p.entrega === "domicilio" ? "a domicilio" : "recoge en tienda"}`, p.resumen ? `Pedido: ${p.resumen}` : ""].filter(Boolean),
        { texto: "Revisar en el panel", url: `${sitio()}${url}` }),
    })),
  ]);
  resultados.forEach((r, i) => { if (r.status === "rejected") console.error(`avisos: ${i ? "correo" : "push"} falló (${r.reason && r.reason.message})`); });
  return resultados;
}

/** Recordatorio de pedidos nuevos que nadie ha abierto. pedidos: [{ id, folio, tipo, fecha }]. */
async function avisarRecordatorio(pedidos, deps = {}) {
  const push = deps.enviarPush || enviarPush, correo = deps.enviarCorreo || enviarCorreo;
  const n = pedidos.length;
  const titulo = n === 1 ? `El pedido ${pedidos[0].folio} sigue sin revisar` : `${n} pedidos nuevos siguen sin revisar`;
  const url = n === 1 ? `/admin/#/pedidos/${pedidos[0].id}` : "/admin/#/pedidos?filtro=nuevos";
  const lista = pedidos.map((p) => `${p.folio}: ${tipoTexto(p.tipo)} para el ${fechaTexto(p.fecha)}`);
  return Promise.allSettled([
    conLimite(push({ titulo, cuerpo: "Llegaron hace más de 2 horas. Toca para revisarlos.", url, etiqueta: "recordatorio" })),
    conLimite(correo({ asunto: titulo, texto: `${titulo}\n\n${lista.join("\n")}\n\nRevísalos: ${sitio()}${url}`, html: correoHtml(titulo, lista, { texto: "Abrir el panel", url: `${sitio()}${url}` }) })),
  ]);
}

module.exports = { enviarPush, enviarCorreo, avisarPedidoNuevo, avisarRecordatorio, sitio };
