// Menú "Más": promociones, ajustes, fechas bloqueadas, ver el sitio y salir.
import { correoSesion } from "../lib/sb.js";
import { esc, confirmar } from "../lib/ui.js";

export async function menu(ctx) {
  ctx.titulo("Más");
  const correo = await correoSesion();
  ctx.main.innerHTML = `
    <ul class="lista">
      <li><a class="fila" href="#/promos"><i class="fa fa-bullhorn"></i><span class="cuerpo"><span class="nombre">Promociones</span><span class="detalle">Banners con fecha de inicio y fin</span></span><i class="fa fa-chevron-right"></i></a></li>
      <li><a class="fila" href="#/ajustes"><i class="fa fa-cog"></i><span class="cuerpo"><span class="nombre">Ajustes</span><span class="detalle">Aviso, horario, anticipación, cerrado, pagos</span></span><i class="fa fa-chevron-right"></i></a></li>
      <li><a class="fila" href="#/pedidos/calendario"><i class="fa fa-ban"></i><span class="cuerpo"><span class="nombre">Bloquear fechas</span><span class="detalle">Días sin pedidos en el cotizador</span></span><i class="fa fa-chevron-right"></i></a></li>
      <li><a class="fila" href="#/avisos"><i class="fa fa-bell"></i><span class="cuerpo"><span class="nombre">Avisos en este teléfono</span><span class="detalle">Notificación cuando llega un pedido</span></span><i class="fa fa-chevron-right"></i></a></li>
      <li><a class="fila" href="#/zonas"><i class="fa fa-map-marker"></i><span class="cuerpo"><span class="nombre">Zonas de entrega</span><span class="detalle">Colonias y costo de envío</span></span><i class="fa fa-chevron-right"></i></a></li>
      <li><a class="fila" href="#/mensajes"><i class="fa fa-whatsapp"></i><span class="cuerpo"><span class="nombre">Mensajes y pagos</span><span class="detalle">Textos de WhatsApp y datos para el anticipo</span></span><i class="fa fa-chevron-right"></i></a></li>
      <li><a class="fila" href="#/respaldos"><i class="fa fa-download"></i><span class="cuerpo"><span class="nombre">Respaldos y fotos</span><span class="detalle">Descargar respaldo, limpiar fotos sin usar</span></span><i class="fa fa-chevron-right"></i></a></li>
      <li><a class="fila" href="#/catalogo/categorias"><i class="fa fa-th-large"></i><span class="cuerpo"><span class="nombre">Categorías del catálogo</span></span><i class="fa fa-chevron-right"></i></a></li>
      <li><a class="fila" href="/" target="_blank" rel="noopener"><i class="fa fa-external-link"></i><span class="cuerpo"><span class="nombre">Ver el sitio</span><span class="detalle">Se abre en otra pestaña</span></span></a></li>
    </ul>
    <section class="seccion" style="margin-top:24px">
      <p class="nota" style="margin-bottom:10px">Entraste como <strong>${esc(correo)}</strong></p>
      <button type="button" class="btn secundario bloque" data-accion="salir"><i class="fa fa-sign-out"></i> Cerrar sesión</button>
    </section>`;
  ctx.main.addEventListener("click", async (e) => {
    if (!e.target.closest('[data-accion="salir"]')) return;
    if (await confirmar({ titulo: "¿Cerrar sesión?", texto: "Tendrás que escribir tu contraseña para volver a entrar.", si: "Cerrar sesión" })) {
      window.dispatchEvent(new Event("cdc:salir"));
    }
  });
}
