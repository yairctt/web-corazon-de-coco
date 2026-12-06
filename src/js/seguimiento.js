/**
 * seguimiento.js - Página /pedido/<token>: muestra el estado de un pedido hecho en la web.
 * El token (no adivinable) viene en la URL; se consulta con la función pública seguimiento_pedido,
 * que no devuelve teléfono, dirección ni notas. La página no carga Analytics y no envía referer.
 * Muestra el diseño del catálogo en el que se basa el pastel, pero nunca las fotos que subió el cliente.
 */
import { esc } from "./comun/sitio.mjs";
import { URL_SB, supabaseDisponible, urlFoto } from "./comun/supabase.mjs";
import { etiquetaLarga } from "./comun/fechas.mjs";
import { enlaceWa } from "./comun/whatsapp.cjs";
import { hora12 } from "./comun/horario.mjs";

const caja = document.getElementById("seguimiento");
const dinero = (n) => `$${Number(n).toLocaleString("es-MX", { maximumFractionDigits: 2 })}`;
const capital = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const NOMBRES = {
  nuevo: "Recibido", esperando_anticipo: "Esperando anticipo", confirmado: "Confirmado", en_preparacion: "En preparación",
  listo: "Listo", entregado: "Entregado", cancelado: "Cancelado", rechazado: "No aceptado",
};
const token = (location.pathname.match(/^\/pedido\/([A-Za-z0-9_-]{20,})\/?$/) || [])[1] || null;
const whatsappSitio = window.WHATSAPP_NUMERO;

/** Devuelve el pedido, null si no existe, o lanza si no hubo conexión. */
async function consultar() {
  const clave = (document.querySelector('meta[name="cdc-supabase-clave"]') || {}).content;
  const r = await fetch(`${URL_SB}/rest/v1/rpc/seguimiento_pedido`, {
    method: "POST",
    headers: { apikey: clave, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ p_token: token }),
    signal: AbortSignal.timeout(8000),
    referrerPolicy: "no-referrer",
  });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

function descripcion(p) {
  const recoger = p.entrega !== "domicilio";
  switch (p.estado) {
    case "nuevo": return p.tipo === "pastel"
      ? "Recibimos tu pedido y te apartamos el día. Confírmalo por WhatsApp para recibir el precio final y los datos del anticipo."
      : "Recibimos tu pedido. Revisamos que tengamos todo y te confirmamos por WhatsApp.";
    case "esperando_anticipo": return `Para confirmar tu pastel falta el anticipo${p.anticipo_porcentaje ? ` (${p.anticipo_porcentaje} % del total)` : ""}. Te enviamos los datos por WhatsApp.`;
    case "confirmado": return "¡Tu pedido está confirmado! Te avisamos cuando esté listo.";
    case "en_preparacion": return "Estamos preparando tu pedido.";
    case "listo": return recoger ? "Tu pedido está listo. Ya puedes pasar por él." : "Tu pedido está listo y saldrá a entrega.";
    case "entregado": return "Entregado. ¡Gracias por tu compra!";
    case "cancelado": return "Este pedido se canceló. Si tienes dudas, escríbenos por WhatsApp.";
    case "rechazado": return "Esta vez no pudimos aceptar tu pedido. Escríbenos por WhatsApp y te ayudamos a encontrar otra opción.";
    default: return "";
  }
}

function pasosHtml(p) {
  if (p.estado === "cancelado" || p.estado === "rechazado") return "";
  const pasos = p.tipo === "pastel"
    ? ["nuevo", "esperando_anticipo", "confirmado", "en_preparacion", "listo", "entregado"]
    : ["nuevo", "confirmado", "en_preparacion", "listo", "entregado"];
  const actual = pasos.indexOf(p.estado);
  return `<ol class="seguimiento-pasos">${pasos.map((e, i) => {
    const clase = i < actual ? "hecho" : i === actual ? "actual" : "";
    const nombre = e === "listo" && p.entrega !== "domicilio" ? "Listo para recoger" : NOMBRES[e];
    return `<li class="${clase}"${i === actual ? ' aria-current="step"' : ""}><span class="seguimiento-punto" aria-hidden="true"></span><span>${esc(nombre)}</span></li>`;
  }).join("")}</ol>`;
}

function detallesHtml(p) {
  const filas = [];
  filas.push(["Fecha", capital(etiquetaLarga(p.fecha))]);
  // Pedido web: franja de 2 h. Pedido capturado en el panel: hora exacta (si la tiene)
  if (p.franja) filas.push(["Horario", `De ${p.franja.replace("-", " a ")}`]);
  else if (p.hora) filas.push(["Hora", hora12(String(p.hora).slice(0, 5))]);
  filas.push(["Entrega", p.entrega === "domicilio" ? `A domicilio${p.colonia ? `, ${p.colonia}` : ""}` : "Pasas a recogerlo (te compartimos la ubicación por WhatsApp)"]);
  const productos = p.tipo === "rebanadas"
    ? `<ul class="seguimiento-lista">${p.items.map((i) => `<li><span>${i.cantidad}× ${esc(i.nombre)}</span><span>${dinero(i.precio * i.cantidad)}</span></li>`).join("")}</ul>`
    : `<p class="mb-0">${esc(p.resumen || "Pastel personalizado")}</p>`;
  let total = "";
  if (p.total !== null && p.total !== undefined) total = dinero(p.total) + (p.envio_por_cotizar ? " + envío por confirmar" : p.costo_envio ? ` (incluye envío de ${dinero(p.costo_envio)})` : "");
  else if (p.precio_referencia) total = `Desde ${dinero(p.precio_referencia)} (el precio final te lo confirmamos por WhatsApp)`;
  else if (p.tipo === "pastel") total = "Te lo confirmamos por WhatsApp";
  return `<dl class="seguimiento-detalles">
      ${filas.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}
      <div><dt>${p.tipo === "pastel" ? "Tu pastel" : "Tu pedido"}</dt><dd>${productos}</dd></div>
      ${p.diseno && p.diseno.nombre ? `<div><dt>Diseño de referencia</dt><dd><a class="seguimiento-diseno" href="${esc(p.diseno.url || "/catalogo")}">${p.diseno.foto ? `<img src="${esc(urlFoto(p.diseno.foto))}" alt="" width="56" height="56" loading="lazy">` : ""}<span>${esc(p.diseno.nombre)}</span></a></dd></div>` : ""}
      ${total ? `<div><dt>Total</dt><dd>${esc(total)}</dd></div>` : ""}
      ${p.anticipo ? `<div><dt>Anticipo recibido</dt><dd>${dinero(p.anticipo)}</dd></div>` : ""}
    </dl>`;
}

function pintar(p) {
  const wa = enlaceWa(p.whatsapp || whatsappSitio, `¡Hola, Corazón de Coco! Les escribo sobre mi pedido ${p.folio}.`);
  const terminado = p.estado === "cancelado" || p.estado === "rechazado";
  document.title = `Pedido ${p.folio} | Corazón de Coco`;
  const saludo = document.getElementById("seguimientoSaludo");
  if (saludo && p.nombre) saludo.textContent = `Hola, ${p.nombre}. Aquí ves en qué va tu pedido. Esta página se actualiza sola.`;
  caja.innerHTML = `
    <div class="seguimiento-cabecera">
      <p class="seguimiento-folio-etiqueta">Folio</p>
      <p class="seguimiento-folio">${esc(p.folio)}</p>
      <span class="seguimiento-chip ${terminado ? "inactivo" : p.estado === "entregado" ? "entregado" : ""}">${esc(NOMBRES[p.estado] || p.estado)}</span>
    </div>
    <p class="seguimiento-descripcion${terminado ? " aviso" : ""}">${esc(descripcion(p))}</p>
    ${pasosHtml(p)}
    ${detallesHtml(p)}
    <a class="seguimiento-wa" href="${esc(wa)}" target="_blank" rel="noopener noreferrer" data-wa-origen="seguimiento"><i class="fa fa-whatsapp"></i> Escribir sobre mi pedido</a>`;
  caja.dataset.estado = p.estado;
}

function noEncontrado() {
  const wa = enlaceWa(whatsappSitio, "¡Hola, Corazón de Coco! No encuentro el enlace para ver mi pedido. ¿Me ayudan, por favor?");
  caja.innerHTML = `
    <p class="seguimiento-descripcion aviso">No encontramos este pedido. Revisa que el enlace esté completo o escríbenos con tu folio.</p>
    <a class="seguimiento-wa" href="${esc(wa)}" target="_blank" rel="noopener noreferrer" data-wa-origen="seguimiento"><i class="fa fa-whatsapp"></i> Escribir por WhatsApp</a>`;
  caja.dataset.estado = "no-encontrado";
}

let ultimo = null;
async function actualizar() {
  if (!token || !supabaseDisponible) return noEncontrado();
  try {
    const p = await consultar();
    if (!p) return noEncontrado();
    const firma = JSON.stringify(p);
    if (firma !== ultimo) { ultimo = firma; pintar(p); }
  } catch (e) {
    if (!ultimo) caja.innerHTML = '<p class="seguimiento-descripcion aviso">No pudimos cargar tu pedido. Revisa tu conexión; lo intentamos de nuevo en un momento.</p>';
  }
}

if (caja) {
  actualizar();
  // Se actualiza al volver a la página y cada minuto mientras está a la vista
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") actualizar(); });
  setInterval(() => { if (document.visibilityState === "visible") actualizar(); }, 60000);
}
