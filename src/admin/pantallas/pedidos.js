// Pedidos: lista (con total del mes), calendario mensual con fechas bloqueadas y alta/edición rápida.
import { sb, q } from "../lib/sb.js";
import {
  $, $$, esc, dinero, fechaAmigable, hora, numeroWhatsApp, toast, confirmar, abrirHoja, ocupado,
  esqueletos, errorConReintento, leerFormulario, marcarErrores,
} from "../lib/ui.js";
import { vincularBorrador } from "../lib/borradores.js";
import { hoyMx, sumarDias, sumarMeses, semanasDelMes, partes, MESES, etiquetaLarga } from "../../js/comun/fechas.mjs";

export const ESTADOS = {
  nuevo: { texto: "Nuevo", chip: "ambar" },
  esperando_anticipo: { texto: "Esperando anticipo", chip: "ambar" },
  confirmado: { texto: "Confirmado", chip: "" },
  en_preparacion: { texto: "En preparación", chip: "" },
  listo: { texto: "Listo", chip: "verde" },
  entregado: { texto: "Entregado", chip: "verde" },
  cancelado: { texto: "Cancelado", chip: "gris" },
  rechazado: { texto: "Rechazado", chip: "gris" },
};
// Cancelados y rechazados no cuentan en totales ni en el calendario
const INACTIVOS = ["cancelado", "rechazado"];
const SELECT_PEDIDO = "id, cliente, telefono, descripcion, fecha, hora, entrega, direccion, total, anticipo, estado, notas, producto_id, producto:productos(nombre)";
const primerDiaMes = (iso) => iso.slice(0, 8) + "01";
const ultimoDiaMes = (iso) => { const { anio, mes } = partes(iso); const [a, m] = sumarMeses(anio, mes, 1); return sumarDias(`${a}-${String(m + 1).padStart(2, "0")}-01`, -1); };

// ----------------------------------------------------------------------------- Tarjeta de pedido
export function enlaceWhatsApp(p) {
  const num = numeroWhatsApp(p.telefono);
  if (!num) return "";
  const texto = `Hola ${p.cliente}, te escribimos de Corazón de Coco sobre tu pedido para ${fechaAmigable(p.fecha, { relativa: false })}.`;
  return `https://wa.me/${num}?text=${encodeURIComponent(texto)}`;
}

/** Tarjeta de un pedido. conEntregar: muestra el botón "Entregado" de un toque. */
export function tarjetaPedido(p, { conEntregar = false } = {}) {
  const e = ESTADOS[p.estado] || ESTADOS.nuevo;
  const que = [p.producto && p.producto.nombre, p.descripcion].filter(Boolean).join(" · ") || "Sin descripción";
  const resta = p.total != null ? Number(p.total) - Number(p.anticipo || 0) : null;
  const wa = enlaceWhatsApp(p);
  const terminado = ["entregado", "cancelado", "rechazado"].includes(p.estado);
  return `
    <div class="tarjeta pedido ${esc(p.estado)}" data-id="${esc(p.id)}">
      <div class="hora">${p.hora ? esc(hora(p.hora)).replace(" ", "<small>") + "</small>" : '<small>Sin hora</small>'}</div>
      <div class="cuerpo">
        <a class="cliente" href="#/pedidos/${esc(p.id)}">${esc(p.cliente)}</a>
        <p class="que">${esc(que)}</p>
        <div class="pie">
          <span class="chip ${e.chip}">${e.texto}</span>
          <span class="chip gris"><i class="fa ${p.entrega === "domicilio" ? "fa-truck" : "fa-shopping-bag"}"></i> ${p.entrega === "domicilio" ? "A domicilio" : "Recoge"}</span>
          ${p.total != null ? `<span class="chip ${resta > 0 && !terminado ? "rojo" : "verde"}">${resta > 0 ? `Resta ${dinero(resta)}` : `Pagado ${dinero(p.total)}`}</span>` : ""}
        </div>
        ${p.entrega === "domicilio" && p.direccion ? `<p class="que" style="margin-top:6px"><i class="fa fa-map-marker"></i> ${esc(p.direccion)}</p>` : ""}
        <div class="botones" style="margin-top:10px">
          ${conEntregar && !terminado ? `<button type="button" class="btn verde chico" data-accion="entregar" data-id="${esc(p.id)}"><i class="fa fa-check"></i> Entregado</button>` : ""}
          ${wa ? `<a class="btn secundario chico" href="${esc(wa)}" target="_blank" rel="noopener"><i class="fa fa-whatsapp"></i> WhatsApp</a>` : ""}
        </div>
      </div>
    </div>`;
}

/** Botones "Entregado" de un toque (con opción de deshacer). alCambiar() vuelve a pintar. */
export function activarEntregar(contenedor, alCambiar) {
  contenedor.addEventListener("click", async (e) => {
    const b = e.target.closest('[data-accion="entregar"]');
    if (!b) return;
    const id = b.dataset.id;
    try {
      const [antes] = await ocupado(b, () => q(() => sb.from("pedidos").select("estado").eq("id", id)));
      await ocupado(b, () => q(() => sb.from("pedidos").update({ estado: "entregado" }).eq("id", id)));
      toast("Marcado como entregado", {
        accion: "Deshacer",
        alAccion: async () => {
          try { await q(() => sb.from("pedidos").update({ estado: antes.estado }).eq("id", id)); alCambiar(); } catch (err) { toast(err.message, { error: true }); }
        },
      });
      alCambiar();
    } catch (err) { toast(err.message, { error: true }); }
  });
}

// ----------------------------------------------------------------------------- Lista
const FILTROS = [["proximos", "Próximos"], ["hoy", "Hoy"], ["pasados", "Pasados"], ["todos", "Todos"]];

function pestanasPedidos(activa) {
  return `<div class="pestanas" role="tablist" aria-label="Vista de pedidos">
    <a href="#/pedidos" role="tab" aria-selected="${activa === "lista"}">Lista</a>
    <a href="#/pedidos/calendario" role="tab" aria-selected="${activa === "calendario"}">Calendario</a>
  </div>`;
}

export async function lista(ctx) {
  ctx.titulo("Pedidos");
  const filtro = FILTROS.some(([f]) => f === ctx.query.filtro) ? ctx.query.filtro : "proximos";
  ctx.main.innerHTML = `
    ${pestanasPedidos("lista")}
    <div id="total-mes"></div>
    <div class="filtros" role="group" aria-label="Mostrar">
      ${FILTROS.map(([f, t]) => `<button type="button" data-filtro="${f}" aria-pressed="${f === filtro}">${t}</button>`).join("")}
    </div>
    <div id="lista-pedidos">${esqueletos(4)}</div>
    <a class="btn rosa flotante" href="#/pedidos/nuevo"><i class="fa fa-plus"></i> Nuevo pedido</a>`;
  $(".filtros", ctx.main).addEventListener("click", (e) => {
    const b = e.target.closest("[data-filtro]");
    if (b) location.hash = `#/pedidos?filtro=${b.dataset.filtro}`;
  });

  const contenedor = $("#lista-pedidos", ctx.main);
  const cargar = async () => {
    const hoy = hoyMx();
    try {
      // Total del mes en curso (sin cancelados): solo se ve en el panel
      const delMes = await q(() => sb.from("pedidos").select("total, estado").gte("fecha", primerDiaMes(hoy)).lte("fecha", ultimoDiaMes(hoy)).not("estado", "in", "(cancelado,rechazado)"));
      if (!ctx.vigente()) return;
      const total = delMes.reduce((s, p) => s + Number(p.total || 0), 0);
      $("#total-mes", ctx.main).innerHTML = `<div class="total-mes"><div><small>Total de ${MESES[partes(hoy).mes]}</small><strong>${dinero(total)}</strong></div><div style="text-align:right"><small>Pedidos</small><strong>${delMes.length}</strong></div></div>`;

      let consulta = sb.from("pedidos").select(SELECT_PEDIDO);
      if (filtro === "proximos") consulta = consulta.gte("fecha", hoy).not("estado", "in", "(entregado,cancelado,rechazado)").order("fecha").order("hora", { nullsFirst: false });
      if (filtro === "hoy") consulta = consulta.eq("fecha", hoy).order("hora", { nullsFirst: false });
      if (filtro === "pasados") consulta = consulta.lt("fecha", hoy).order("fecha", { ascending: false }).limit(100);
      if (filtro === "todos") consulta = consulta.order("fecha", { ascending: false }).limit(200);
      const filas = await q(() => consulta);
      if (!ctx.vigente()) return;
      if (!filas.length) {
        contenedor.innerHTML = `<div class="vacio"><i class="fa fa-calendar-o"></i><p>${filtro === "proximos" ? "No hay pedidos próximos." : "No hay pedidos aquí."}</p></div>`;
        return;
      }
      let html = "", dia = null;
      for (const p of filas) {
        if (p.fecha !== dia) { dia = p.fecha; html += `<h2 class="grupo-dia">${esc(fechaAmigable(dia))}</h2>`; }
        html += tarjetaPedido(p, { conEntregar: p.fecha <= sumarDias(hoy, 1) });
      }
      contenedor.innerHTML = html;
    } catch (e) {
      if (ctx.vigente()) errorConReintento(contenedor, e, cargar);
    }
  };
  activarEntregar(contenedor, cargar);
  await cargar();
}

// ----------------------------------------------------------------------------- Calendario + fechas bloqueadas
export async function calendario(ctx) {
  ctx.titulo("Calendario");
  const hoy = hoyMx();
  let { anio, mes } = partes(ctx.query.mes ? `${ctx.query.mes}-01` : hoy);
  let elegido = ctx.query.dia || hoy;
  let datos = { pedidos: [], bloqueadas: new Map(), capacidad: null };

  ctx.main.innerHTML = `
    ${pestanasPedidos("calendario")}
    <div class="tarjeta">
      <div class="mes-cabecera">
        <button type="button" class="btn-icono" data-mover="-1" aria-label="Mes anterior"><i class="fa fa-chevron-left"></i></button>
        <h2 id="titulo-mes" aria-live="polite"></h2>
        <button type="button" class="btn-icono" data-mover="1" aria-label="Mes siguiente"><i class="fa fa-chevron-right"></i></button>
      </div>
      <div id="rejilla">${esqueletos(3)}</div>
      <div class="leyenda-mes">
        <span><i style="background:var(--rosa)"></i> Pedidos del día</span>
        <span><i style="background:repeating-linear-gradient(45deg,#f6eeee,#f6eeee 3px,#fff 3px,#fff 6px)"></i> Bloqueado</span>
        <span><i style="background:var(--azul)"></i> Lleno</span>
      </div>
    </div>
    <section class="seccion" style="margin-top:16px" id="detalle-dia" aria-live="polite"></section>`;

  const pintarMes = () => {
    $("#titulo-mes", ctx.main).textContent = `${MESES[mes]} ${anio}`;
    const porDia = new Map();
    for (const p of datos.pedidos) if (!INACTIVOS.includes(p.estado)) porDia.set(p.fecha, (porDia.get(p.fecha) || 0) + 1);
    const semanas = semanasDelMes(anio, mes);
    $("#rejilla", ctx.main).innerHTML = `
      <table class="mes" role="grid" aria-labelledby="titulo-mes">
        <thead><tr>${["L", "M", "M", "J", "V", "S", "D"].map((d, i) => `<th scope="col"><abbr title="${["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"][i]}">${d}</abbr></th>`).join("")}</tr></thead>
        <tbody>${semanas.map((s) => `<tr>${s.map((iso) => {
          if (!iso) return "<td></td>";
          const n = porDia.get(iso) || 0;
          const bloqueado = datos.bloqueadas.has(iso);
          const lleno = datos.capacidad && n >= datos.capacidad;
          const clases = [iso === hoy && "hoy", iso < hoy && "pasado", bloqueado && "bloqueado", lleno && "lleno"].filter(Boolean).join(" ");
          const etiqueta = `${etiquetaLarga(iso)}: ${n ? `${n} pedido${n > 1 ? "s" : ""}` : "sin pedidos"}${bloqueado ? ", bloqueado" : ""}${lleno ? ", lleno" : ""}`;
          return `<td><button type="button" class="${clases}" data-dia="${iso}" aria-pressed="${iso === elegido}" aria-label="${esc(etiqueta)}"><span class="num">${partes(iso).dia}</span>${n ? `<span class="cuenta">${n}</span>` : ""}</button></td>`;
        }).join("")}</tr>`).join("")}</tbody>
      </table>`;
  };

  const pintarDia = () => {
    const caja = $("#detalle-dia", ctx.main);
    const delDia = datos.pedidos.filter((p) => p.fecha === elegido);
    const bloqueo = datos.bloqueadas.get(elegido);
    const pasado = elegido < hoy;
    caja.innerHTML = `
      <h2 class="titulo-seccion inicial">${esc(fechaAmigable(elegido))}</h2>
      ${bloqueo !== undefined ? `<div class="aviso rojo"><i class="fa fa-ban"></i><span>Día bloqueado: en el cotizador no se puede elegir.${bloqueo ? ` Motivo: ${esc(bloqueo)}` : ""}</span></div>` : ""}
      <div class="botones" style="margin-bottom:14px">
        <a class="btn rosa chico" href="#/pedidos/nuevo?fecha=${elegido}"><i class="fa fa-plus"></i> Pedido este día</a>
        ${pasado ? "" : bloqueo !== undefined
          ? `<button type="button" class="btn secundario chico" data-accion="desbloquear"><i class="fa fa-unlock"></i> Desbloquear</button>`
          : `<button type="button" class="btn secundario chico" data-accion="bloquear"><i class="fa fa-ban"></i> Bloquear día</button>`}
      </div>
      ${delDia.length ? delDia.map((p) => tarjetaPedido(p, { conEntregar: elegido <= sumarDias(hoy, 1) })).join("") : '<div class="vacio"><p>Sin pedidos este día.</p></div>'}`;
  };

  const cargar = async () => {
    const desde = `${anio}-${String(mes + 1).padStart(2, "0")}-01`;
    const hasta = ultimoDiaMes(desde);
    try {
      const [pedidos, bloqueadas, ajustes] = await Promise.all([
        q(() => sb.from("pedidos").select(SELECT_PEDIDO).gte("fecha", desde).lte("fecha", hasta).order("fecha").order("hora", { nullsFirst: false })),
        q(() => sb.from("fechas_bloqueadas").select("fecha, motivo").gte("fecha", desde).lte("fecha", hasta)),
        q(() => sb.from("ajustes").select("capacidad_por_dia").eq("id", 1)),
      ]);
      if (!ctx.vigente()) return;
      datos = { pedidos, bloqueadas: new Map(bloqueadas.map((b) => [b.fecha, b.motivo || ""])), capacidad: ajustes[0] && ajustes[0].capacidad_por_dia };
      pintarMes();
      pintarDia();
    } catch (e) {
      if (ctx.vigente()) errorConReintento($("#rejilla", ctx.main), e, cargar);
    }
  };

  ctx.main.addEventListener("click", async (e) => {
    const mover = e.target.closest("[data-mover]");
    if (mover) {
      [anio, mes] = sumarMeses(anio, mes, Number(mover.dataset.mover));
      elegido = `${anio}-${String(mes + 1).padStart(2, "0")}-01`;
      if (elegido.slice(0, 7) === hoy.slice(0, 7)) elegido = hoy;
      history.replaceState(null, "", `#/pedidos/calendario?mes=${elegido.slice(0, 7)}&dia=${elegido}`);
      await cargar();
      return;
    }
    const dia = e.target.closest("[data-dia]");
    if (dia) {
      elegido = dia.dataset.dia;
      history.replaceState(null, "", `#/pedidos/calendario?mes=${elegido.slice(0, 7)}&dia=${elegido}`);
      $$("[data-dia]", ctx.main).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.dia === elegido)));
      pintarDia();
      return;
    }
    const accion = e.target.closest("[data-accion]");
    if (accion && accion.dataset.accion === "bloquear") {
      const motivo = await pedirMotivo(elegido);
      if (motivo === null) return;
      try {
        await q(() => sb.from("fechas_bloqueadas").upsert({ fecha: elegido, motivo: motivo || null }));
        toast("Día bloqueado. Ya no se puede elegir en el cotizador.");
        await cargar();
      } catch (err) { toast(err.message, { error: true }); }
    }
    if (accion && accion.dataset.accion === "desbloquear") {
      try {
        await q(() => sb.from("fechas_bloqueadas").delete().eq("fecha", elegido));
        toast("Día desbloqueado");
        await cargar();
      } catch (err) { toast(err.message, { error: true }); }
    }
  });
  activarEntregar(ctx.main, cargar);
  await cargar();
}

function pedirMotivo(iso) {
  return new Promise((resolver) => {
    const { hoja, cerrar } = abrirHoja(`
      <h2>Bloquear ${esc(fechaAmigable(iso))}</h2>
      <p>Nadie podrá elegir este día en el cotizador del sitio. Los pedidos que ya tienes no cambian.</p>
      <form novalidate>
        <label class="campo"><span class="etiqueta">Motivo (opcional, solo lo ves tú)</span>
          <input class="entrada" name="motivo" maxlength="120" placeholder="Ej. Vacaciones, evento grande" autofocus></label>
        <div class="botones">
          <button type="button" class="btn secundario" data-r="no">Cancelar</button>
          <button type="submit" class="btn">Bloquear</button>
        </div>
      </form>`, { etiqueta: "Bloquear día", alCerrar: (v) => resolver(typeof v === "string" ? v : null) });
    const form = hoja.querySelector("form");
    form.motivo.focus();
    hoja.querySelector('[data-r="no"]').addEventListener("click", () => cerrar(null));
    form.addEventListener("submit", (e) => { e.preventDefault(); cerrar(form.motivo.value.trim()); });
  });
}

// ----------------------------------------------------------------------------- Alta y edición
export async function formulario(ctx) {
  const id = ctx.params.id;
  ctx.titulo(id ? "Pedido" : "Nuevo pedido");
  ctx.volver("#/pedidos");
  ctx.main.innerHTML = esqueletos(6);
  let pedido, productos, ajustes;
  try {
    [pedido, productos, ajustes] = await Promise.all([
      id ? q(() => sb.from("pedidos").select("*").eq("id", id)).then((r) => r[0]) : null,
      q(() => sb.from("productos").select("id, nombre, visible, categoria:categorias(nombre, orden)").order("nombre")),
      q(() => sb.from("ajustes").select("capacidad_por_dia").eq("id", 1)).then((r) => r[0] || {}),
    ]);
  } catch (e) {
    errorConReintento(ctx.main, e, () => formulario(ctx));
    return;
  }
  if (!ctx.vigente()) return;
  if (id && !pedido) { ctx.main.innerHTML = '<div class="vacio"><p>Este pedido ya no existe.</p></div>'; return; }
  const p = pedido || { fecha: ctx.query.fecha || "", entrega: "recoger", estado: "nuevo" };

  // Productos agrupados por categoría para el selector
  const grupos = new Map();
  for (const pr of productos) {
    const c = (pr.categoria && pr.categoria.nombre) || "Otros";
    if (!grupos.has(c)) grupos.set(c, { orden: (pr.categoria && pr.categoria.orden) || 0, items: [] });
    grupos.get(c).items.push(pr);
  }
  const opcionesProducto = [...grupos.entries()].sort((a, b) => a[1].orden - b[1].orden)
    .map(([c, g]) => `<optgroup label="${esc(c)}">${g.items.map((pr) => `<option value="${esc(pr.id)}" ${pr.id === p.producto_id ? "selected" : ""}>${esc(pr.nombre)}</option>`).join("")}</optgroup>`).join("");

  ctx.main.innerHTML = `
    <form id="form-pedido" novalidate>
      <label class="campo"><span class="etiqueta">Cliente *</span>
        <input class="entrada" name="cliente" autocomplete="off" required maxlength="120" value="${esc(p.cliente || "")}"></label>
      <label class="campo"><span class="etiqueta">Teléfono (WhatsApp)</span>
        <input class="entrada" name="telefono" type="tel" inputmode="tel" autocomplete="off" maxlength="20" placeholder="10 dígitos" value="${esc(p.telefono || "")}"></label>
      <label class="campo"><span class="etiqueta">Producto del catálogo (opcional)</span>
        <select class="entrada" name="producto_id"><option value="">— Ninguno / personalizado —</option>${opcionesProducto}</select></label>
      <label class="campo"><span class="etiqueta">Descripción</span>
        <textarea class="entrada" name="descripcion" maxlength="1000" placeholder="Sabor, tamaño, decoración, dedicatoria…">${esc(p.descripcion || "")}</textarea></label>
      <div class="dos-col">
        <label class="campo"><span class="etiqueta">Fecha *</span>
          <input class="entrada" name="fecha" type="date" required value="${esc(p.fecha || "")}"></label>
        <label class="campo"><span class="etiqueta">Hora</span>
          <input class="entrada" name="hora" type="time" value="${esc((p.hora || "").slice(0, 5))}"></label>
      </div>
      <div id="aviso-fecha"></div>
      <fieldset class="campo" style="border:0;padding:0;margin:0 0 16px">
        <legend class="etiqueta">Entrega</legend>
        <div class="segmentos">
          <label><input type="radio" name="entrega" value="recoger" ${p.entrega !== "domicilio" ? "checked" : ""}><span>Recoge en tienda</span></label>
          <label><input type="radio" name="entrega" value="domicilio" ${p.entrega === "domicilio" ? "checked" : ""}><span>A domicilio</span></label>
        </div>
      </fieldset>
      <label class="campo" id="campo-direccion"><span class="etiqueta">Dirección</span>
        <textarea class="entrada" name="direccion" maxlength="300" style="min-height:72px">${esc(p.direccion || "")}</textarea></label>
      <div class="dos-col">
        <label class="campo"><span class="etiqueta">Total</span>
          <span class="con-prefijo"><span>$</span><input class="entrada" name="total" type="number" inputmode="decimal" min="0" step="0.01" value="${p.total ?? ""}"></span></label>
        <label class="campo"><span class="etiqueta">Anticipo</span>
          <span class="con-prefijo"><span>$</span><input class="entrada" name="anticipo" type="number" inputmode="decimal" min="0" step="0.01" value="${p.anticipo ?? ""}"></span></label>
      </div>
      <p class="nota" id="resta" style="margin:-8px 0 16px"></p>
      <label class="campo"><span class="etiqueta">Estado</span>
        <select class="entrada" name="estado">${Object.entries(ESTADOS).map(([k, v]) => `<option value="${k}" ${k === p.estado ? "selected" : ""}>${v.texto}</option>`).join("")}</select></label>
      <label class="campo"><span class="etiqueta">Notas (solo para ti)</span>
        <textarea class="entrada" name="notas" maxlength="1000" style="min-height:72px">${esc(p.notas || "")}</textarea></label>
      ${id ? `<div class="botones" style="margin-bottom:8px">
        ${enlaceWhatsApp(p) ? `<a class="btn secundario chico" href="${esc(enlaceWhatsApp(p))}" target="_blank" rel="noopener"><i class="fa fa-whatsapp"></i> Escribir al cliente</a>` : ""}
        <button type="button" class="btn peligro chico" data-accion="borrar"><i class="fa fa-trash"></i> Borrar</button>
      </div>` : ""}
      <div class="acciones-form">
        <a class="btn secundario" href="#/pedidos">Cancelar</a>
        <button class="btn" type="submit">Guardar</button>
      </div>
    </form>`;

  const form = $("#form-pedido", ctx.main);
  const borrador = vincularBorrador(form, `pedido:${id || "nuevo"}`);
  const actualizar = async () => {
    const d = leerFormulario(form);
    $("#campo-direccion", form).hidden = d.entrega !== "domicilio";
    const total = Number(d.total || 0), anticipo = Number(d.anticipo || 0);
    $("#resta", form).textContent = d.total ? (total - anticipo > 0 ? `Resta por cobrar: ${dinero(total - anticipo)}` : "Pagado completo") : "";
  };
  let ultimaFecha = null;
  const revisarFecha = async () => {
    const f = form.fecha.value;
    const caja = $("#aviso-fecha", form);
    if (!f || f === ultimaFecha) return;
    ultimaFecha = f;
    try {
      const [bloq, delDia] = await Promise.all([
        q(() => sb.from("fechas_bloqueadas").select("fecha, motivo").eq("fecha", f)),
        q(() => sb.from("pedidos").select("id").eq("fecha", f).not("estado", "in", "(cancelado,rechazado)")),
      ]);
      const otros = delDia.filter((x) => x.id !== id).length;
      const avisos = [];
      if (f < hoyMx() && !id) avisos.push("Esta fecha ya pasó.");
      if (bloq.length) avisos.push("Este día está bloqueado en el calendario.");
      if (ajustes.capacidad_por_dia && otros >= ajustes.capacidad_por_dia) avisos.push(`Ya tienes ${otros} pedidos ese día (tu límite es ${ajustes.capacidad_por_dia}).`);
      else if (otros) avisos.push(`Ese día ya tienes ${otros} pedido${otros > 1 ? "s" : ""}.`);
      caja.innerHTML = avisos.length ? `<div class="aviso ambar" role="status"><i class="fa fa-info-circle"></i><span>${avisos.map(esc).join(" ")} Puedes guardarlo de todos modos.</span></div>` : "";
    } catch { caja.innerHTML = ""; }
  };
  form.addEventListener("input", actualizar);
  form.addEventListener("change", (e) => { actualizar(); if (e.target.name === "fecha") revisarFecha(); });
  form.addEventListener("borrador-restaurado", () => { actualizar(); revisarFecha(); });
  actualizar();
  if (p.fecha) revisarFecha();

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const d = leerFormulario(form);
    const errores = {};
    if (!d.cliente.trim()) errores.cliente = "Escribe el nombre del cliente.";
    if (!d.fecha) errores.fecha = "Elige la fecha de entrega.";
    if (d.telefono && !numeroWhatsApp(d.telefono)) errores.telefono = "Revisa el número: deben ser 10 dígitos.";
    if (d.total !== "" && Number(d.total) < 0) errores.total = "El total no puede ser negativo.";
    if (d.anticipo !== "" && d.total !== "" && Number(d.anticipo) > Number(d.total)) errores.anticipo = "El anticipo es mayor que el total.";
    if (!marcarErrores(form, errores)) return;
    const fila = {
      cliente: d.cliente.trim(), telefono: d.telefono.trim() || null, producto_id: d.producto_id || null,
      descripcion: d.descripcion.trim(), fecha: d.fecha, hora: d.hora || null, entrega: d.entrega,
      direccion: d.entrega === "domicilio" ? d.direccion.trim() || null : null,
      total: d.total === "" ? null : Number(d.total), anticipo: d.anticipo === "" ? null : Number(d.anticipo),
      estado: d.estado, notas: d.notas.trim() || null,
    };
    const boton = form.querySelector("button[type=submit]");
    try {
      await ocupado(boton, () => q(() => (id ? sb.from("pedidos").update(fila).eq("id", id) : sb.from("pedidos").insert(fila))));
      borrador.limpiar();
      toast(id ? "Pedido guardado" : "Pedido agregado");
      location.hash = `#/pedidos/calendario?mes=${fila.fecha.slice(0, 7)}&dia=${fila.fecha}`;
    } catch (err) { toast(err.message, { error: true }); }
  });

  form.addEventListener("click", async (e) => {
    if (!e.target.closest('[data-accion="borrar"]')) return;
    const si = await confirmar({
      titulo: "¿Borrar este pedido?",
      texto: "Si el cliente canceló, mejor cambia el estado a “Cancelado”: así queda en tu historial. Borrarlo no se puede deshacer.",
      si: "Borrar", peligro: true,
    });
    if (!si) return;
    try {
      await q(() => sb.from("pedidos").delete().eq("id", id));
      borrador.limpiar();
      toast("Pedido borrado");
      location.hash = "#/pedidos";
    } catch (err) { toast(err.message, { error: true }); }
  });
  return () => borrador.soltar();
}
