// Service worker del panel (/admin/sw.js, alcance /admin/): muestra los avisos push de pedidos nuevos
// y abre el pedido al tocarlos. No guarda nada en caché (el panel siempre trae datos frescos).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { cuerpo: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.titulo || "Corazón de Coco", {
    body: d.cuerpo || "",
    tag: d.etiqueta || "aviso",
    renotify: true,
    icon: "/admin/icono-192.png",
    badge: "/admin/icono-192.png",
    data: { url: d.url || "/admin/#/hoy" },
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const destino = new URL((e.notification.data && e.notification.data.url) || "/admin/#/hoy", self.location.origin).href;
  e.waitUntil((async () => {
    const ventanas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const v of ventanas) {
      if (v.url.includes("/admin")) {
        await v.focus();
        if ("navigate" in v) { try { await v.navigate(destino); } catch (err) { /* ventana sin control: ya está enfocada */ } }
        return;
      }
    }
    await self.clients.openWindow(destino);
  })());
});
