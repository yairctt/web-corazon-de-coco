// "Avisos en este teléfono": instalar el panel en la pantalla de inicio (iPhone) y activar las notificaciones
// de pedidos nuevos. En iPhone (iOS 16.4 o más) las notificaciones solo funcionan con el panel agregado a inicio.
import { sb, q } from "../lib/sb.js";
import { $, esc, toast, ocupado } from "../lib/ui.js";

const meta = (n) => (document.querySelector(`meta[name="${n}"]`) || {}).content || "";
export const esIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const instalada = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const soportaPush = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

function claveVapid() {
  const b = meta("cdc-vapid").replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b + "=".repeat((4 - (b.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** Suscripción push de este teléfono (o null). */
export async function suscripcionActual() {
  if (!soportaPush()) return null;
  const reg = await navigator.serviceWorker.getRegistration("/admin/");
  return reg ? reg.pushManager.getSubscription() : null;
}

function nombreDispositivo() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "iPad";
  if (/Android/.test(ua)) return "Android";
  if (/Mac/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows";
  return "Otro";
}

export async function pantalla(ctx) {
  ctx.titulo("Avisos en este teléfono");
  ctx.volver("#/mas");
  const pintar = async () => {
    let contenido;
    if (!meta("cdc-vapid")) {
      contenido = `<div class="aviso ambar"><i class="fa fa-info-circle"></i><span>Los avisos del teléfono todavía no están configurados en el sitio. Los pedidos nuevos te siguen llegando por correo.</span></div>`;
    } else if (esIphone() && !instalada()) {
      contenido = `
        <div class="tarjeta seccion pasos-instalar">
          <h2 class="titulo-seccion"><i class="fa fa-mobile"></i> Primero, agrega el panel a tu pantalla de inicio</h2>
          <p class="nota" style="margin-bottom:12px">En iPhone, los avisos solo funcionan con el panel instalado como app (iOS 16.4 o más reciente).</p>
          <ol>
            <li>En Safari, toca el botón <strong>Compartir</strong> <span class="icono-compartir" aria-hidden="true"><i class="fa fa-share-square-o"></i></span> (abajo, en medio).</li>
            <li>Desliza y toca <strong>Agregar a pantalla de inicio</strong>.</li>
            <li>Toca <strong>Agregar</strong>. Aparece el ícono <strong>“Mi panel”</strong> con el corazón.</li>
            <li>Abre el panel desde ese ícono y vuelve a <strong>Más → Avisos en este teléfono</strong> para activarlos.</li>
          </ol>
        </div>`;
    } else if (!soportaPush()) {
      contenido = `<div class="aviso ambar"><i class="fa fa-info-circle"></i><span>Este navegador no puede recibir avisos. Los pedidos nuevos te siguen llegando por correo.</span></div>`;
    } else if (Notification.permission === "denied") {
      contenido = `<div class="aviso rojo"><i class="fa fa-ban"></i><span>Los avisos están bloqueados para el panel.
        ${esIphone() ? "Para permitirlos: Ajustes del iPhone → Notificaciones → Mi panel → Permitir notificaciones." : "Permítelos en los ajustes del navegador para este sitio."}</span></div>`;
    } else {
      const sub = await suscripcionActual();
      contenido = sub ? `
        <div class="aviso verde"><i class="fa fa-check-circle"></i><span><strong>Avisos activados en este teléfono.</strong> Cuando llegue un pedido nuevo te llegará una notificación.</span></div>
        <div class="botones">
          <button type="button" class="btn" data-accion="probar"><i class="fa fa-bell"></i> Probar aviso</button>
          <button type="button" class="btn secundario" data-accion="desactivar">Desactivar en este teléfono</button>
        </div>` : `
        <div class="tarjeta seccion">
          <h2 class="titulo-seccion"><i class="fa fa-bell"></i> Avisos de pedidos nuevos</h2>
          <p class="nota" style="margin-bottom:12px">Te llega una notificación en cuanto alguien hace un pedido en el sitio, y un recordatorio si pasan 2 horas sin revisarlo.</p>
          <button type="button" class="btn bloque" data-accion="activar"><i class="fa fa-bell"></i> Activar avisos</button>
        </div>`;
    }
    ctx.main.innerHTML = `${contenido}
      <p class="nota" style="margin-top:18px"><i class="fa fa-envelope-o"></i> Además, cada pedido nuevo te llega por correo.</p>`;
  };

  ctx.main.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-accion]");
    if (!b) return;
    try {
      if (b.dataset.accion === "activar") {
        await ocupado(b, async () => {
          const permiso = await Notification.requestPermission();
          if (permiso !== "granted") throw new Error("No diste permiso para los avisos.");
          const reg = await navigator.serviceWorker.register("/admin/sw.js", { scope: "/admin/" });
          await navigator.serviceWorker.ready;
          const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: claveVapid() }));
          const j = sub.toJSON();
          await q(() => sb.from("suscripciones_push").upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, dispositivo: nombreDispositivo() }, { onConflict: "endpoint" }));
        });
        toast("Avisos activados en este teléfono");
      }
      if (b.dataset.accion === "probar") {
        const r = await ocupado(b, async () => {
          const { data } = await sb.auth.getSession();
          const res = await fetch("/api/avisos-prueba", { method: "POST", headers: { Authorization: `Bearer ${data.session && data.session.access_token}` } });
          return res.ok ? res.json() : null;
        });
        toast(r && r.entregadas ? "Listo: en unos segundos te llega el aviso de prueba." : "No se pudo enviar el aviso de prueba. Intenta de nuevo.", { error: !(r && r.entregadas) });
      }
      if (b.dataset.accion === "desactivar") {
        await ocupado(b, async () => {
          const sub = await suscripcionActual();
          if (sub) {
            await q(() => sb.from("suscripciones_push").delete().eq("endpoint", sub.endpoint));
            await sub.unsubscribe();
          }
        });
        toast("Avisos desactivados en este teléfono");
      }
    } catch (err) { toast(err.message || "Algo salió mal.", { error: true }); }
    pintar();
  });
  await pintar();
}

/** Aviso en "Hoy" para activar las notificaciones (hasta que se activen o se oculte). */
export async function avisoHoy() {
  try {
    if (localStorage.getItem("cdc-panel-sin-aviso-push")) return "";
    if (!meta("cdc-vapid")) return "";
    if (soportaPush() && Notification.permission === "granted" && (await suscripcionActual())) return "";
    if (!(esIphone() || soportaPush())) return "";
  } catch { return ""; }
  return `<div class="aviso" id="aviso-push"><i class="fa fa-bell"></i><span>¿Quieres un aviso en el teléfono cuando llegue un pedido?
    <a href="#/avisos">${esIphone() && !instalada() ? "Instala el panel y activa los avisos" : "Activar avisos"}</a> ·
    <button type="button" class="btn-texto" data-accion="ocultar-aviso-push">Ahora no</button></span></div>`;
}
