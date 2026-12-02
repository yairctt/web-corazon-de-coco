// Inicio "Hoy": interruptores Disponible/Agotado de las rebanadas, entregas de hoy y mañana y accesos rápidos.
import { sb, q, urlFoto } from "../lib/sb.js";
import { $, esc, dinero, toast, esqueletos, errorConReintento, interruptor } from "../lib/ui.js";
import { tarjetaPedido, activarEntregar } from "./pedidos.js";
import { hojaCerrar } from "./ajustes.js";
import { hoyMx, sumarDias, etiquetaLarga } from "../../js/comun/fechas.mjs";
import { fechaCorta } from "../../js/comun/sitio.mjs";

export async function inicio(ctx) {
  ctx.titulo("Hoy");
  const hoy = hoyMx();
  const h = new Date().getHours();
  ctx.main.innerHTML = `
    <p class="saludo">${h < 12 ? "Buenos días" : h < 19 ? "Buenas tardes" : "Buenas noches"}</p>
    <p class="subtitulo inicial">${esc(etiquetaLarga(hoy))}</p>
    <div id="aviso-cerrado"></div>
    <section class="seccion" aria-labelledby="t-rebanadas">
      <h2 class="titulo-seccion" id="t-rebanadas"><i class="fa fa-birthday-cake"></i> Rebanadas de hoy <a class="extra" href="#/rebanadas">Editar</a></h2>
      <div id="rebanadas-hoy">${esqueletos(3)}</div>
    </section>
    <section class="seccion" aria-labelledby="t-entregas">
      <h2 class="titulo-seccion" id="t-entregas"><i class="fa fa-truck"></i> Entregas de hoy y mañana <a class="extra" href="#/pedidos">Ver todos</a></h2>
      <div id="entregas">${esqueletos(2)}</div>
    </section>
    <section class="seccion" aria-labelledby="t-accesos">
      <h2 class="titulo-seccion" id="t-accesos">Accesos rápidos</h2>
      <div class="accesos">
        <a class="acceso" href="#/pedidos/nuevo"><i class="fa fa-plus-circle"></i>Nuevo pedido</a>
        <a class="acceso" href="#/pedidos/calendario"><i class="fa fa-ban"></i>Bloquear fecha</a>
        <button type="button" class="acceso" data-accion="cerrar"><i class="fa fa-moon-o"></i><span id="texto-cerrar">Cerrar temporalmente</span></button>
        <a class="acceso" href="#/rebanadas/nueva"><i class="fa fa-camera"></i>Nueva rebanada</a>
        <a class="acceso" href="#/promos"><i class="fa fa-bullhorn"></i>Promociones</a>
        <a class="acceso" href="#/ajustes"><i class="fa fa-cog"></i>Ajustes</a>
      </div>
    </section>`;

  let ajustes = null;
  const pintarCerrado = () => {
    const caja = $("#aviso-cerrado", ctx.main);
    $("#texto-cerrar", ctx.main).textContent = ajustes && ajustes.cerrado ? "Volver a abrir" : "Cerrar temporalmente";
    caja.innerHTML = ajustes && ajustes.cerrado
      ? `<div class="aviso rojo" role="status"><i class="fa fa-moon-o"></i><span><strong>Estás cerrada temporalmente.</strong> El sitio avisa que no se toman pedidos${ajustes.cerrado_hasta ? ` hasta el ${esc(fechaCorta(ajustes.cerrado_hasta))}` : ""}. <button type="button" class="btn-texto" data-accion="cerrar">Volver a abrir</button></span></div>`
      : "";
  };

  // --- Rebanadas: un toque cambia Disponible / Agotado (se ve al instante en el sitio)
  const cajaRebanadas = $("#rebanadas-hoy", ctx.main);
  const cargarRebanadas = async () => {
    try {
      const filas = await q(() => sb.from("rebanadas").select("id, nombre, precio, foto, disponible").eq("publicada", true).order("orden").order("nombre"));
      if (!ctx.vigente()) return;
      if (!filas.length) {
        cajaRebanadas.innerHTML = `<div class="vacio"><i class="fa fa-birthday-cake"></i><p>No hay rebanadas publicadas.</p><p style="margin-top:12px"><a class="btn rosa chico" href="#/rebanadas/nueva">Agregar rebanada</a></p></div>`;
        return;
      }
      const disponibles = filas.filter((r) => r.disponible).length;
      cajaRebanadas.innerHTML = `
        <p class="nota" style="margin-bottom:8px" id="resumen-rebanadas">${disponibles} de ${filas.length} disponibles</p>
        <ul class="lista">${filas.map((r) => `
          <li class="fila">
            ${r.foto ? `<img class="foto" src="${esc(urlFoto(r.foto))}" alt="" loading="lazy" width="52" height="52">` : '<span class="foto" aria-hidden="true"></span>'}
            <div class="cuerpo">
              <div class="nombre">${esc(r.nombre)}</div>
              <div class="estado-rebanada ${r.disponible ? "si" : "no"}" id="estado-${esc(r.id)}">${r.disponible ? "Disponible" : "Agotado"} · ${dinero(r.precio)}</div>
            </div>
            ${interruptor({ marcado: r.disponible, etiqueta: `${r.nombre}: disponible hoy`, datos: `data-rebanada="${esc(r.id)}" data-nombre="${esc(r.nombre)}" data-precio="${esc(r.precio)}" aria-describedby="estado-${esc(r.id)}"` })}
          </li>`).join("")}</ul>`;
    } catch (e) {
      if (ctx.vigente()) errorConReintento(cajaRebanadas, e, cargarRebanadas);
    }
  };
  const cambiarDisponible = async (input, valor) => {
    const { rebanada: id, nombre, precio } = input.dataset;
    input.checked = valor;
    input.disabled = true;
    const estado = document.getElementById(`estado-${id}`);
    try {
      await q(() => sb.from("rebanadas").update({ disponible: valor }).eq("id", id));
      estado.className = `estado-rebanada ${valor ? "si" : "no"}`;
      estado.textContent = `${valor ? "Disponible" : "Agotado"} · ${dinero(precio)}`;
      const todos = [...cajaRebanadas.querySelectorAll("[data-rebanada]")];
      $("#resumen-rebanadas", ctx.main).textContent = `${todos.filter((x) => x.checked).length} de ${todos.length} disponibles`;
      toast(`${nombre}: ${valor ? "disponible" : "agotado por hoy"}`, { accion: "Deshacer", alAccion: () => cambiarDisponible(input, !valor) });
    } catch (e) {
      input.checked = !valor;
      toast(e.message, { error: true });
    } finally {
      input.disabled = false;
    }
  };
  cajaRebanadas.addEventListener("change", (e) => {
    const input = e.target.closest("[data-rebanada]");
    if (input) cambiarDisponible(input, input.checked);
  });

  // --- Entregas de hoy y mañana (con "Entregado" de un toque)
  const cajaEntregas = $("#entregas", ctx.main);
  const cargarEntregas = async () => {
    try {
      const filas = await q(() => sb.from("pedidos")
        .select("id, cliente, telefono, descripcion, fecha, hora, entrega, direccion, total, anticipo, estado, producto:productos(nombre)")
        .gte("fecha", hoy).lte("fecha", sumarDias(hoy, 1)).not("estado", "in", "(cancelado,rechazado)")
        .order("fecha").order("hora", { nullsFirst: false }));
      if (!ctx.vigente()) return;
      const bloque = (dia, titulo) => {
        const delDia = filas.filter((p) => p.fecha === dia);
        const pendientes = delDia.filter((p) => p.estado !== "entregado").length;
        return `<h3 class="grupo-dia">${titulo} ${delDia.length ? `· ${pendientes ? `${pendientes} por entregar` : "todo entregado"}` : ""}</h3>
          ${delDia.length ? delDia.map((p) => tarjetaPedido(p, { conEntregar: true })).join("") : '<p class="nota">Sin entregas.</p>'}`;
      };
      cajaEntregas.innerHTML = bloque(hoy, "Hoy") + bloque(sumarDias(hoy, 1), "Mañana");
    } catch (e) {
      if (ctx.vigente()) errorConReintento(cajaEntregas, e, cargarEntregas);
    }
  };
  activarEntregar(cajaEntregas, cargarEntregas);

  // --- Cerrar temporalmente / volver a abrir
  ctx.main.addEventListener("click", async (e) => {
    if (!e.target.closest('[data-accion="cerrar"]')) return;
    const nuevos = await hojaCerrar(ajustes);
    if (nuevos) { ajustes = nuevos; pintarCerrado(); }
  });
  const cargarAjustes = async () => {
    try {
      ajustes = (await q(() => sb.from("ajustes").select("*").eq("id", 1)))[0];
      if (ctx.vigente()) pintarCerrado();
    } catch { /* el aviso es opcional */ }
  };

  await Promise.all([cargarRebanadas(), cargarEntregas(), cargarAjustes()]);
}
