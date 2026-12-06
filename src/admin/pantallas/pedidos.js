// Pedidos: lista (con total del mes), calendario mensual con fechas bloqueadas y alta/edición rápida.
import { sb, q } from "../lib/sb.js";
import {
  $, $$, esc, dinero, fechaAmigable, hora, numeroWhatsApp, toast, confirmar, abrirHoja, ocupado,
  esqueletos, errorConReintento, leerFormulario, marcarErrores,
} from "../lib/ui.js";
import { vincularBorrador } from "../lib/borradores.js";
import {
  botonesAcciones, activarFlujo, acciones, ejecutarAccion, urlSeguimiento, marcarVistos,
  ESTADOS_CON_CORREO, casillaCorreo, enviarCorreoEstado, textoCorreo,
} from "../lib/flujo.js";
import { htmlReferencias, chipsReferencia, firmarFotos, activarReferencias } from "../lib/referencias.js";
import { hoyMx, sumarDias, sumarMeses, semanasDelMes, partes, MESES, etiquetaLarga } from "../../js/comun/fechas.mjs";
import { LIMITES, validarNombre, validarTelefono, validarCorreo, validarDireccion, validarNotasPanel, filtrarTelefono, limpiarTexto } from "../../js/comun/validacion.mjs";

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
export const SELECT_PEDIDO = "id, folio, tipo, origen, cliente, telefono, correo, descripcion, fecha, hora, franja, entrega, direccion, colonia, costo_envio, envio_por_cotizar, " +
  "total, anticipo, precio_referencia, estado, notas, producto_id, token_seguimiento, aparta_hasta, visto_en, creado_en, motivo_rechazo, diseno, fotos_cliente, " +
  "producto:productos(nombre), items:pedido_items(nombre, cantidad, precio)";
const primerDiaMes = (iso) => iso.slice(0, 8) + "01";
const ultimoDiaMes = (iso) => { const { anio, mes } = partes(iso); const [a, m] = sumarMeses(anio, mes, 1); return sumarDias(`${a}-${String(m + 1).padStart(2, "0")}-01`, -1); };

// ----------------------------------------------------------------------------- Tarjeta de pedido
export function enlaceWhatsApp(p) {
  const num = numeroWhatsApp(p.telefono);
  if (!num) return "";
  const texto = `Hola ${p.cliente}, te escribimos de Corazón de Coco sobre tu pedido para ${fechaAmigable(p.fecha, { relativa: false })}.`;
  return `https://wa.me/${num}?text=${encodeURIComponent(texto)}`;
}

/** Qué se pidió, en una línea: rebanadas ("2× Brownie"), producto del catálogo o descripción. */
export function quePidio(p) {
  if (p.items && p.items.length) return p.items.map((i) => `${i.cantidad}× ${i.nombre}`).join(", ");
  // Pedido web basado en un diseño: la descripción ya dice "Basado en: …" (no se repite el producto)
  return [!p.diseno && p.producto && p.producto.nombre, p.descripcion].filter(Boolean).join(" · ") || "Sin descripción";
}

const horaCorta = (p) => (p.franja ? esc(p.franja.split("-")[0]) + `<small>a ${esc(p.franja.split("-")[1])}</small>`
  : p.hora ? esc(hora(p.hora)).replace(" ", "<small>") + "</small>" : "<small>Sin hora</small>");

/** Tarjeta de un pedido. conEntregar: botón "Entregado" de un toque. Los "Nuevo" muestran Aceptar / No aceptar.
 *  conFotos: muestra en grande el diseño del catálogo y las fotos del cliente (bandeja de nuevos); si no, solo chips.
 *  Después de pintar, firmarFotos(contenedor) completa las fotos y activarReferencias() abre el visor. */
export function tarjetaPedido(p, { conEntregar = false, conFecha = false, conFotos = false } = {}) {
  const e = ESTADOS[p.estado] || ESTADOS.nuevo;
  const resta = p.total != null ? Number(p.total) - Number(p.anticipo || 0) : null;
  const wa = enlaceWhatsApp(p);
  const terminado = ["entregado", "cancelado", "rechazado"].includes(p.estado);
  const vence = p.estado === "nuevo" && p.aparta_hasta ? Math.round((Date.parse(p.aparta_hasta) - Date.now()) / 3600e3) : null;
  return `
    <div class="tarjeta pedido ${esc(p.estado)}" data-id="${esc(p.id)}">
      <div class="hora">${horaCorta(p)}</div>
      <div class="cuerpo">
        <a class="cliente" href="#/pedidos/${esc(p.id)}">${esc(p.cliente)}</a>
        <p class="que">${p.folio ? `<strong>${esc(p.folio)}</strong> · ` : ""}${esc(quePidio(p))}</p>
        ${conFecha ? `<p class="que inicial">${esc(fechaAmigable(p.fecha))}</p>` : ""}
        <div class="pie">
          <span class="chip ${e.chip}">${e.texto}</span>
          ${p.origen === "web" ? '<span class="chip"><i class="fa fa-globe"></i> Web</span>' : ""}
          <span class="chip gris">${p.entrega === "domicilio" ? '<i class="fa fa-truck"></i>' : '<i class="fa fa-shopping-bag"></i>'} ${p.entrega === "domicilio" ? (p.colonia ? esc(p.colonia) : "A domicilio") : "Recoge"}</span>
          ${p.total != null ? `<span class="chip ${resta > 0 && !terminado ? "rojo" : "verde"}">${resta > 0 ? `Resta ${dinero(resta)}` : `Pagado ${dinero(p.total)}`}</span>`
            : p.precio_referencia ? `<span class="chip gris">Desde ${dinero(p.precio_referencia)}</span>` : ""}
          ${vence !== null ? `<span class="chip ${vence <= 6 ? "rojo" : "ambar"}">${vence > 0 ? `Apartado ${vence} h más` : "Apartado vencido"}</span>` : ""}
          ${conFotos ? "" : chipsReferencia(p)}
        </div>
        ${conFotos ? htmlReferencias(p) : ""}
        ${p.entrega === "domicilio" && p.direccion ? `<p class="que" style="margin-top:6px"><i class="fa fa-map-marker"></i> ${esc(p.direccion)}</p>` : ""}
        <div class="botones" style="margin-top:10px">
          ${p.estado === "nuevo" ? botonesAcciones(p) : ""}
          ${conEntregar && !terminado && p.estado !== "nuevo" ? `<button type="button" class="btn verde chico" data-accion="entregar" data-id="${esc(p.id)}"><i class="fa fa-check"></i> Entregado</button>` : ""}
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
const FILTROS = [["nuevos", "Nuevos"], ["proximos", "Próximos"], ["hoy", "Hoy"], ["pasados", "Pasados"], ["todos", "Todos"]];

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
      if (filtro === "nuevos") consulta = consulta.eq("estado", "nuevo").order("creado_en");
      if (filtro === "proximos") consulta = consulta.gte("fecha", hoy).not("estado", "in", "(entregado,cancelado,rechazado)").order("fecha").order("hora", { nullsFirst: false });
      if (filtro === "hoy") consulta = consulta.eq("fecha", hoy).order("hora", { nullsFirst: false });
      if (filtro === "pasados") consulta = consulta.lt("fecha", hoy).order("fecha", { ascending: false }).limit(100);
      if (filtro === "todos") consulta = consulta.order("fecha", { ascending: false }).limit(200);
      const filas = await q(() => consulta);
      if (!ctx.vigente()) return;
      if (!filas.length) {
        contenedor.innerHTML = `<div class="vacio"><i class="fa fa-calendar-o"></i><p>${filtro === "proximos" ? "No hay pedidos próximos." : filtro === "nuevos" ? "No hay pedidos nuevos por revisar." : "No hay pedidos aquí."}</p></div>`;
        return;
      }
      visibles = filas;
      if (filtro === "nuevos") marcarVistos(filas);
      let html = "", dia = null;
      if (filtro === "nuevos") html = filas.map((p) => tarjetaPedido(p, { conFecha: true, conFotos: true })).join("");
      else for (const p of filas) {
        if (p.fecha !== dia) { dia = p.fecha; html += `<h2 class="grupo-dia">${esc(fechaAmigable(dia))}</h2>`; }
        html += tarjetaPedido(p, { conEntregar: p.fecha <= sumarDias(hoy, 1) });
      }
      contenedor.innerHTML = html;
      firmarFotos(contenedor);
    } catch (e) {
      if (ctx.vigente()) errorConReintento(contenedor, e, cargar);
    }
  };
  let visibles = [];
  activarReferencias(contenedor, (id) => visibles.find((p) => p.id === id));
  activarEntregar(contenedor, cargar);
  activarFlujo(contenedor, (id) => visibles.find((p) => p.id === id), cargar);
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
        <span><i class="muestra-sin-domicilio"></i> Sin domicilio</span>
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
          const b = datos.bloqueadas.get(iso);
          const bloqueado = !!b && b.tipo === "todo";
          const sinDomicilio = !!b && b.tipo === "sin_domicilio";
          const lleno = datos.capacidad && n >= datos.capacidad;
          const clases = [iso === hoy && "hoy", iso < hoy && "pasado", bloqueado && "bloqueado", sinDomicilio && "sin-domicilio", lleno && "lleno"].filter(Boolean).join(" ");
          const etiqueta = `${etiquetaLarga(iso)}: ${n ? `${n} pedido${n > 1 ? "s" : ""}` : "sin pedidos"}${bloqueado ? ", bloqueado" : ""}${sinDomicilio ? ", sin entrega a domicilio" : ""}${lleno ? ", lleno" : ""}`;
          return `<td><button type="button" class="${clases}" data-dia="${iso}" aria-pressed="${iso === elegido}" aria-label="${esc(etiqueta)}"><span class="num">${partes(iso).dia}</span>${n ? `<span class="cuenta">${n}</span>` : ""}</button></td>`;
        }).join("")}</tr>`).join("")}</tbody>
      </table>`;
  };

  const pintarDia = () => {
    const caja = $("#detalle-dia", ctx.main);
    const delDia = datos.pedidos.filter((p) => p.fecha === elegido);
    const b = datos.bloqueadas.get(elegido);
    const bloqueo = b && b.tipo === "todo" ? b.motivo : undefined;
    const sinDomicilio = b && b.tipo === "sin_domicilio";
    const pasado = elegido < hoy;
    caja.innerHTML = `
      <h2 class="titulo-seccion inicial">${esc(fechaAmigable(elegido))}</h2>
      ${bloqueo !== undefined ? `<div class="aviso rojo"><i class="fa fa-ban"></i><span>Día bloqueado: en el sitio no se puede elegir.${bloqueo ? ` Motivo: ${esc(bloqueo)}` : ""}</span></div>` : ""}
      ${sinDomicilio ? `<div class="aviso ambar"><i class="fa fa-truck"></i><span>Este día no hay entrega a domicilio: en el sitio solo se puede recoger.${b.motivo ? ` Motivo: ${esc(b.motivo)}` : ""}</span></div>` : ""}
      <div class="botones" style="margin-bottom:14px">
        <a class="btn rosa chico" href="#/pedidos/nuevo?fecha=${elegido}"><i class="fa fa-plus"></i> Pedido este día</a>
        ${pasado ? "" : bloqueo !== undefined
          ? `<button type="button" class="btn secundario chico" data-accion="desbloquear"><i class="fa fa-unlock"></i> Desbloquear</button>`
          : `<button type="button" class="btn secundario chico" data-accion="bloquear"><i class="fa fa-ban"></i> Bloquear día</button>
             ${sinDomicilio
               ? `<button type="button" class="btn secundario chico" data-accion="desbloquear"><i class="fa fa-truck"></i> Volver a entregar a domicilio</button>`
               : `<button type="button" class="btn secundario chico" data-accion="sin-domicilio"><i class="fa fa-truck"></i> Sin domicilio</button>`}`}
      </div>
      ${delDia.length ? delDia.map((p) => tarjetaPedido(p, { conEntregar: elegido <= sumarDias(hoy, 1) })).join("") : '<div class="vacio"><p>Sin pedidos este día.</p></div>'}`;
  };

  const cargar = async () => {
    const desde = `${anio}-${String(mes + 1).padStart(2, "0")}-01`;
    const hasta = ultimoDiaMes(desde);
    try {
      const [pedidos, bloqueadas, ajustes] = await Promise.all([
        q(() => sb.from("pedidos").select(SELECT_PEDIDO).gte("fecha", desde).lte("fecha", hasta).order("fecha").order("hora", { nullsFirst: false })),
        q(() => sb.from("fechas_bloqueadas").select("fecha, tipo, motivo").gte("fecha", desde).lte("fecha", hasta)),
        q(() => sb.from("ajustes").select("capacidad_por_dia").eq("id", 1)),
      ]);
      if (!ctx.vigente()) return;
      datos = { pedidos, bloqueadas: new Map(bloqueadas.map((b) => [b.fecha, { tipo: b.tipo, motivo: b.motivo || "" }])), capacidad: ajustes[0] && ajustes[0].capacidad_por_dia };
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
    if (accion && (accion.dataset.accion === "bloquear" || accion.dataset.accion === "sin-domicilio")) {
      const tipo = accion.dataset.accion === "bloquear" ? "todo" : "sin_domicilio";
      const motivo = await pedirMotivo(elegido, tipo);
      if (motivo === null) return;
      try {
        await q(() => sb.from("fechas_bloqueadas").upsert({ fecha: elegido, tipo, motivo: motivo || null }));
        toast(tipo === "todo" ? "Día bloqueado. Ya no se puede elegir en el sitio." : "Listo: ese día solo se puede recoger.");
        await cargar();
      } catch (err) { toast(err.message, { error: true }); }
    }
    if (accion && accion.dataset.accion === "desbloquear") {
      try {
        await q(() => sb.from("fechas_bloqueadas").delete().eq("fecha", elegido));
        toast("Listo: el día queda normal.");
        await cargar();
      } catch (err) { toast(err.message, { error: true }); }
    }
  });
  activarEntregar(ctx.main, cargar);
  activarFlujo(ctx.main, (id) => datos.pedidos.find((p) => p.id === id), cargar);
  await cargar();
}

function pedirMotivo(iso, tipo = "todo") {
  return new Promise((resolver) => {
    const { hoja, cerrar } = abrirHoja(`
      <h2>${tipo === "todo" ? "Bloquear" : "Sin domicilio el"} ${esc(fechaAmigable(iso))}</h2>
      <p>${tipo === "todo" ? "Nadie podrá elegir este día en el sitio. Los pedidos que ya tienes no cambian." : "Ese día el sitio solo ofrecerá “Paso a recogerlo”. Los pedidos que ya tienes no cambian."}</p>
      <form novalidate>
        <label class="campo"><span class="etiqueta">Motivo (opcional, solo lo ves tú)</span>
          <input class="entrada" name="motivo" maxlength="120" placeholder="${tipo === "todo" ? "Ej. Vacaciones, evento grande" : "Ej. no hay quien reparta"}" autofocus></label>
        <div class="botones">
          <button type="button" class="btn secundario" data-r="no">Cancelar</button>
          <button type="submit" class="btn">${tipo === "todo" ? "Bloquear" : "Sin domicilio"}</button>
        </div>
      </form>`, { etiqueta: tipo === "todo" ? "Bloquear día" : "Sin domicilio", alCerrar: (v) => resolver(typeof v === "string" ? v : null) });
    const form = hoja.querySelector("form");
    form.motivo.focus();
    hoja.querySelector('[data-r="no"]').addEventListener("click", () => cerrar(null));
    form.addEventListener("submit", (e) => { e.preventDefault(); cerrar(form.motivo.value.trim()); });
  });
}

// ----------------------------------------------------------------------------- Alta y edición
const ETIQUETAS_COTIZACION = { tamano: "Tamaño", porciones: "Porciones", pan: "Pan", relleno: "Relleno", ocasion: "Ocasión", dedicatoria: "Dedicatoria", referencia: "Diseño", cambios: "Cambios" };

/** Resumen de un pedido web (lo que pidió el cliente): solo lectura. */
function resumenWeb(p) {
  const filas = [];
  if (p.tipo === "rebanadas" && p.items.length) {
    filas.push(`<ul class="lista-items">${p.items.map((i) => `<li><span>${i.cantidad}× ${esc(i.nombre)}</span><strong>${dinero(i.precio * i.cantidad)}</strong></li>`).join("")}</ul>`);
  }
  if (p.tipo === "pastel" && p.cotizacion) {
    filas.push(`<dl class="detalles-cotizacion">${Object.entries(ETIQUETAS_COTIZACION).filter(([k]) => p.cotizacion[k])
      .map(([k, t]) => `<div><dt>${t}</dt><dd>${esc(p.cotizacion[k])}</dd></div>`).join("")}</dl>`);
    if (p.precio_referencia) filas.push(`<p class="nota">Precio “desde” que vio el cliente: ${dinero(p.precio_referencia)}</p>`);
  }
  filas.push(htmlReferencias(p));
  if (p.franja) filas.push(`<p class="nota"><i class="fa fa-clock-o"></i> Horario: de ${esc(p.franja.replace("-", " a "))}</p>`);
  if (p.entrega === "domicilio") filas.push(`<p class="nota"><i class="fa fa-truck"></i> ${esc(p.colonia || "Domicilio")} · ${p.envio_por_cotizar ? "envío por cotizar (su colonia no estaba en la lista)" : p.costo_envio != null ? `envío ${dinero(p.costo_envio)}` : ""}</p>`);
  return filas.join("");
}

export async function formulario(ctx) {
  const id = ctx.params.id;
  ctx.titulo(id ? "Pedido" : "Nuevo pedido");
  ctx.volver("#/pedidos");
  ctx.main.innerHTML = esqueletos(6);
  let pedido, productos, ajustes, rebanadas;
  try {
    [pedido, productos, ajustes, rebanadas] = await Promise.all([
      id ? q(() => sb.from("pedidos").select(`${SELECT_PEDIDO}, cotizacion, piezas:pedido_items(rebanada_id, nombre, cantidad, precio)`).eq("id", id)).then((r) => r[0]) : null,
      q(() => sb.from("productos").select("id, nombre, visible, categoria:categorias(nombre, orden)").order("nombre")),
      q(() => sb.from("ajustes").select("capacidad_por_dia").eq("id", 1)).then((r) => r[0] || {}),
      q(() => sb.from("rebanadas").select("id, nombre, precio, stock, nivel, publicada").order("orden").order("nombre")),
    ]);
  } catch (e) {
    errorConReintento(ctx.main, e, () => formulario(ctx));
    return;
  }
  if (!ctx.vigente()) return;
  if (id && !pedido) { ctx.main.innerHTML = '<div class="vacio"><p>Este pedido ya no existe.</p></div>'; return; }
  // Un pedido que captura la dueña ya está aceptado: empieza como "Confirmado"
  const p = pedido || { fecha: ctx.query.fecha || "", entrega: "recoger", estado: "confirmado", tipo: ctx.query.tipo === "rebanadas" ? "rebanadas" : "pastel", origen: "panel", items: [], piezas: [] };
  const esWeb = p.origen === "web";
  if (id) { ctx.titulo(p.folio ? `Pedido ${p.folio}` : "Pedido"); marcarVistos([p]); }

  // Productos agrupados por categoría para el selector
  const grupos = new Map();
  for (const pr of productos) {
    const c = (pr.categoria && pr.categoria.nombre) || "Otros";
    if (!grupos.has(c)) grupos.set(c, { orden: (pr.categoria && pr.categoria.orden) || 0, items: [] });
    grupos.get(c).items.push(pr);
  }
  const opcionesProducto = [...grupos.entries()].sort((a, b) => a[1].orden - b[1].orden)
    .map(([c, g]) => `<optgroup label="${esc(c)}">${g.items.map((pr) => `<option value="${esc(pr.id)}" ${pr.id === p.producto_id ? "selected" : ""}>${esc(pr.nombre)}</option>`).join("")}</optgroup>`).join("");

  // Rebanadas del pedido (panel): cantidad por rebanada
  const piezasIniciales = Object.fromEntries((p.piezas || []).filter((x) => x.rebanada_id).map((x) => [x.rebanada_id, x.cantidad]));
  // Máximo por rebanada: 20, o lo que queda en inventario (más lo que este pedido ya apartó)
  const maxPiezas = (r) => Math.min(LIMITES.cantidad, r.stock == null ? LIMITES.cantidad : r.stock + (piezasIniciales[r.id] || 0));
  const filaRebanada = (r) => {
    const cant = piezasIniciales[r.id] || 0;
    const info = r.stock == null ? "sin contar" : r.stock === 0 ? "agotada" : `quedan ${r.stock}`;
    return `<li class="fila" data-rebanada="${esc(r.id)}" data-precio="${esc(r.precio)}" data-nombre="${esc(r.nombre)}">
      <div class="cuerpo"><div class="nombre">${esc(r.nombre)}</div><div class="detalle">${dinero(r.precio)} · ${info}</div></div>
      <div class="stepper" role="group" aria-label="Cantidad de ${esc(r.nombre)}">
        <button type="button" class="btn-icono" data-pieza="-1" aria-label="Quitar una"><i class="fa fa-minus"></i></button>
        <output class="cantidad" aria-live="polite">${cant}</output>
        <button type="button" class="btn-icono" data-pieza="1" aria-label="Agregar una"><i class="fa fa-plus"></i></button>
      </div></li>`;
  };
  const listaRebanadas = rebanadas.filter((r) => r.publicada || piezasIniciales[r.id]);
  const acc = id ? acciones(p) : [];

  ctx.main.innerHTML = `
    ${id ? `<section class="tarjeta seccion resumen-pedido">
      <div class="pie" style="margin-bottom:8px">
        <span class="chip ${(ESTADOS[p.estado] || ESTADOS.nuevo).chip}">${(ESTADOS[p.estado] || ESTADOS.nuevo).texto}</span>
        <span class="chip gris">${p.tipo === "rebanadas" ? "Rebanadas" : "Pastel"}</span>
        ${esWeb ? '<span class="chip"><i class="fa fa-globe"></i> Desde la web</span>' : ""}
        ${p.motivo_rechazo ? `<span class="chip gris">Motivo: ${esc(p.motivo_rechazo)}</span>` : ""}
      </div>
      ${esWeb ? resumenWeb(p) : ""}
      ${acc.length ? `<div class="botones" style="margin-top:12px">${botonesAcciones(p, { chicos: false })}</div>` : ""}
      <div class="botones" style="margin-top:10px">
        ${enlaceWhatsApp(p) ? `<a class="btn secundario chico" href="${esc(enlaceWhatsApp(p))}" target="_blank" rel="noopener"><i class="fa fa-whatsapp"></i> Escribir al cliente</a>` : ""}
        ${p.token_seguimiento ? `<button type="button" class="btn secundario chico" data-accion="copiar-seguimiento"><i class="fa fa-link"></i> Copiar enlace de seguimiento</button>` : ""}
      </div>
    </section>` : ""}
    <form id="form-pedido" novalidate>
      ${esWeb ? `<input type="hidden" name="tipo" value="${esc(p.tipo)}">` : `<fieldset class="campo" style="border:0;padding:0;margin:0 0 16px">
        <legend class="etiqueta">¿Qué pidió?</legend>
        <div class="segmentos">
          <label><input type="radio" name="tipo" value="pastel" ${p.tipo !== "rebanadas" ? "checked" : ""}><span>Pastel u otro</span></label>
          <label><input type="radio" name="tipo" value="rebanadas" ${p.tipo === "rebanadas" ? "checked" : ""}><span>Rebanadas</span></label>
        </div>
      </fieldset>`}
      <label class="campo"><span class="etiqueta">Cliente *</span>
        <input class="entrada" name="cliente" autocomplete="off" required maxlength="${LIMITES.nombre.max}" value="${esc(p.cliente || "")}"></label>
      <label class="campo"><span class="etiqueta">Teléfono (WhatsApp)</span>
        <input class="entrada" name="telefono" type="tel" inputmode="numeric" autocomplete="off" maxlength="${LIMITES.telefonoEscrito}" placeholder="10 dígitos" value="${esc(p.telefono || "")}"></label>
      <label class="campo"><span class="etiqueta">Correo (opcional)</span>
        <input class="entrada" name="correo" type="email" inputmode="email" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="${LIMITES.correo}" placeholder="nombre@ejemplo.com" value="${esc(p.correo || "")}">
        <span class="ayuda">Para avisarle por correo cuando cambie el estado.</span></label>
      <div id="campos-pastel">
        <label class="campo"><span class="etiqueta">Producto del catálogo (opcional)</span>
          <select class="entrada" name="producto_id"><option value="">— Ninguno / personalizado —</option>${opcionesProducto}</select></label>
      </div>
      ${esWeb ? "" : `<div id="campos-rebanadas" class="campo">
        <span class="etiqueta">Rebanadas</span>
        <ul class="lista" id="piezas">${listaRebanadas.map(filaRebanada).join("") || '<li class="fila"><span class="nota">No hay rebanadas publicadas.</span></li>'}</ul>
        <p class="nota" id="suma-piezas" style="margin-top:6px"></p>
        <input type="hidden" name="piezas_json" value="${esc(JSON.stringify(piezasIniciales))}">
      </div>`}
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
      <label class="campo" id="campo-direccion"><span class="etiqueta">Dirección *</span>
        <textarea class="entrada" name="direccion" maxlength="${LIMITES.direccion.max}" style="min-height:72px">${esc(p.direccion || "")}</textarea></label>
      <div class="dos-col">
        <label class="campo"><span class="etiqueta">Total</span>
          <span class="con-prefijo"><span>$</span><input class="entrada" name="total" type="number" inputmode="decimal" min="0" step="0.01" value="${p.total ?? ""}"></span></label>
        <label class="campo"><span class="etiqueta">Anticipo</span>
          <span class="con-prefijo"><span>$</span><input class="entrada" name="anticipo" type="number" inputmode="decimal" min="0" step="0.01" value="${p.anticipo ?? ""}"></span></label>
      </div>
      <p class="nota" id="resta" style="margin:-8px 0 16px"></p>
      <label class="campo"><span class="etiqueta">Estado</span>
        <select class="entrada" name="estado">${Object.entries(ESTADOS).map(([k, v]) => `<option value="${k}" ${k === p.estado ? "selected" : ""}>${v.texto}</option>`).join("")}</select>
        ${id ? '<span class="ayuda">Para avisarle al cliente, mejor usa los botones de arriba.</span>' : ""}</label>
      <div id="correo-estado"></div>
      <label class="campo"><span class="etiqueta">Notas (solo para ti)</span>
        <textarea class="entrada" name="notas" maxlength="${LIMITES.notasPanel}" style="min-height:72px">${esc(p.notas || "")}</textarea></label>
      ${id ? `<div class="botones" style="margin-bottom:8px">
        <button type="button" class="btn peligro chico" data-accion="borrar"><i class="fa fa-trash"></i> Borrar</button>
      </div>` : ""}
      <div class="acciones-form">
        <a class="btn secundario" href="#/pedidos">Cancelar</a>
        <button class="btn" type="submit">Guardar</button>
      </div>
    </form>`;

  const form = $("#form-pedido", ctx.main);
  if (id) { firmarFotos(ctx.main); activarReferencias(ctx.main, () => p); }
  const piezasDe = (d) => { try { return JSON.parse(d.piezas_json || "{}") || {}; } catch { return {}; } };
  // Mismas reglas que el formulario del sitio (src/js/comun/validacion.mjs); el teléfono es opcional aquí
  const validar = (d) => {
    const errores = {};
    const nombre = validarNombre(d.cliente, { quien: "cliente" });
    const tel = validarTelefono(d.telefono, { opcional: true });
    const correo = validarCorreo(d.correo);
    // A domicilio la dirección es obligatoria (misma regla que el sitio: 5–200)
    const dir = d.entrega === "domicilio" ? validarDireccion(d.direccion) : { error: null };
    const notas = validarNotasPanel(d.notas);
    if (nombre.error) errores.cliente = nombre.error;
    if (notas.error) errores.notas = notas.error;
    if (tel.error) errores.telefono = tel.error;
    if (correo.error) errores.correo = correo.error;
    if (!d.fecha) errores.fecha = "Elige la fecha de entrega.";
    if (dir.error) errores.direccion = dir.error;
    if (d.total !== "" && Number(d.total) < 0) errores.total = "El total no puede ser negativo.";
    if (d.anticipo !== "" && d.total !== "" && Number(d.anticipo) > Number(d.total)) errores.anticipo = "El anticipo es mayor que el total.";
    if (!esWeb && d.tipo === "rebanadas" && form.piezas_json && !Object.keys(piezasDe(d)).length) errores.piezas_json = "Elige al menos una rebanada con +.";
    return errores;
  };
  const borrador = vincularBorrador(form, `pedido:${id || "nuevo"}`, { validar });
  const piezas = () => piezasDe({ piezas_json: form.piezas_json ? form.piezas_json.value : "{}" });
  const pintarPiezas = () => {
    if (!form.piezas_json) return;
    const sel = piezas();
    let suma = 0, n = 0;
    $$("#piezas [data-rebanada]", form).forEach((li) => {
      const c = sel[li.dataset.rebanada] || 0;
      li.querySelector(".cantidad").textContent = c;
      suma += c * Number(li.dataset.precio); n += c;
    });
    $("#suma-piezas", form).textContent = n ? `${n} pieza${n === 1 ? "" : "s"} · ${dinero(suma)}` : "Elige las rebanadas con + y −.";
    return suma;
  };
  const actualizar = () => {
    const d = leerFormulario(form);
    const rebanadasSel = d.tipo === "rebanadas";
    $("#campos-pastel", form).hidden = rebanadasSel;
    if ($("#campos-rebanadas", form)) $("#campos-rebanadas", form).hidden = !rebanadasSel;
    $("#campo-direccion", form).hidden = d.entrega !== "domicilio";
    pintarPiezas();
    const total = Number(d.total || 0), anticipo = Number(d.anticipo || 0);
    $("#resta", form).textContent = d.total ? (total - anticipo > 0 ? `Resta por cobrar: ${dinero(total - anticipo)}` : "Pagado completo") : "";
    // Al cambiar el estado de un pedido con correo: casilla "Avisar por correo" (marcada)
    const correo = validarCorreo(d.correo);
    const conCasilla = !!id && d.estado !== p.estado && ESTADOS_CON_CORREO.includes(d.estado) && !!correo.valor && !correo.error;
    const caja = $("#correo-estado", form);
    if (!conCasilla) caja.innerHTML = "";
    else if (!caja.innerHTML || caja.dataset.correo !== correo.valor) { caja.innerHTML = casillaCorreo({ correo: correo.valor }); caja.dataset.correo = correo.valor; }
  };
  form.addEventListener("click", (e) => {
    const b = e.target.closest("[data-pieza]");
    if (!b) return;
    const li = b.closest("[data-rebanada]");
    const sel = piezas();
    const reb = listaRebanadas.find((x) => x.id === li.dataset.rebanada);
    const tope = reb ? maxPiezas(reb) : LIMITES.cantidad;
    const antes = sel[li.dataset.rebanada] || 0;
    if (Number(b.dataset.pieza) > 0 && antes >= tope) {
      toast(tope >= LIMITES.cantidad ? `Máximo ${LIMITES.cantidad} piezas por rebanada.` : `Solo quedan ${tope} en inventario.`, { error: true });
      return;
    }
    sel[li.dataset.rebanada] = Math.max(0, Math.min(tope, antes + Number(b.dataset.pieza)));
    if (!sel[li.dataset.rebanada]) delete sel[li.dataset.rebanada];
    form.piezas_json.value = JSON.stringify(sel);
    form.piezas_json.dispatchEvent(new Event("change", { bubbles: true }));
  });
  let ultimaFecha = null;
  const revisarFecha = async () => {
    const f = form.fecha.value;
    const caja = $("#aviso-fecha", form);
    if (!f || f === ultimaFecha) return;
    ultimaFecha = f;
    try {
      const [bloq, delDia] = await Promise.all([
        q(() => sb.from("fechas_bloqueadas").select("fecha, tipo").eq("fecha", f)),
        q(() => sb.from("pedidos").select("id, tipo").eq("fecha", f).not("estado", "in", "(cancelado,rechazado)")),
      ]);
      const otros = delDia.filter((x) => x.id !== id && x.tipo === "pastel").length;
      const avisos = [];
      if (f < hoyMx() && !id) avisos.push("Esta fecha ya pasó.");
      if (bloq.length && bloq[0].tipo === "todo") avisos.push("Este día está bloqueado en el calendario.");
      if (bloq.length && bloq[0].tipo === "sin_domicilio") avisos.push("Este día no hay entrega a domicilio.");
      if (ajustes.capacidad_por_dia && otros >= ajustes.capacidad_por_dia) avisos.push(`Ya tienes ${otros} pasteles ese día (tu límite es ${ajustes.capacidad_por_dia}).`);
      else if (otros) avisos.push(`Ese día ya tienes ${otros} pastel${otros > 1 ? "es" : ""}.`);
      caja.innerHTML = avisos.length ? `<div class="aviso ambar" role="status"><i class="fa fa-info-circle"></i><span>${avisos.map(esc).join(" ")} Puedes guardarlo de todos modos.</span></div>` : "";
    } catch { caja.innerHTML = ""; }
  };
  form.addEventListener("input", (e) => {
    if (e.target.name === "telefono") { // solo números, espacios, guiones, paréntesis y +52
      const limpio = filtrarTelefono(e.target.value);
      if (limpio !== e.target.value) e.target.value = limpio;
    }
    actualizar();
  });
  form.addEventListener("change", (e) => { actualizar(); if (e.target.name === "fecha") revisarFecha(); });
  form.addEventListener("borrador-restaurado", () => { actualizar(); revisarFecha(); });
  actualizar();
  if (p.fecha) revisarFecha();

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const d = leerFormulario(form);
    const sel = piezas();
    const conPiezas = !esWeb && d.tipo === "rebanadas";
    const errores = validar(d);
    if (errores.piezas_json) toast(errores.piezas_json, { error: true });
    if (!marcarErrores(form, errores)) return;
    const nombre = validarNombre(d.cliente, { quien: "cliente" });
    const tel = validarTelefono(d.telefono, { opcional: true });
    const correo = validarCorreo(d.correo);
    const dir = d.entrega === "domicilio" ? validarDireccion(d.direccion) : { valor: "", error: null };
    const sumaPiezas = conPiezas ? listaRebanadas.reduce((s, r) => s + (sel[r.id] || 0) * Number(r.precio), 0) : 0;
    const fila = {
      tipo: d.tipo, cliente: nombre.valor, telefono: tel.valor || null, correo: correo.valor || null, producto_id: conPiezas ? null : d.producto_id || null,
      descripcion: limpiarTexto(d.descripcion, { lineas: true }), fecha: d.fecha, hora: d.hora || null, entrega: d.entrega,
      direccion: d.entrega === "domicilio" ? dir.valor || null : null,
      total: d.total === "" ? (conPiezas ? sumaPiezas : null) : Number(d.total), anticipo: d.anticipo === "" ? null : Number(d.anticipo),
      estado: d.estado, notas: validarNotasPanel(d.notas).valor || null,
    };
    if (esWeb) delete fila.tipo;
    const boton = form.querySelector("button[type=submit]");
    const cambiaronPiezas = conPiezas && JSON.stringify(sel) !== JSON.stringify(piezasIniciales);
    const avisarCorreo = !!(form.avisar_correo && form.avisar_correo.checked);
    let resultadoCorreo = null;
    try {
      await ocupado(boton, async () => {
        const [guardado] = await q(() => (id ? sb.from("pedidos").update(fila).eq("id", id).select("id") : sb.from("pedidos").insert(fila).select("id")));
        if (conPiezas && (cambiaronPiezas || !id)) {
          // Las piezas se reemplazan: la base de datos devuelve las anteriores al inventario y descuenta las nuevas
          try {
            if (id) await q(() => sb.from("pedido_items").delete().eq("pedido_id", id));
            await q(() => sb.from("pedido_items").insert(listaRebanadas.filter((r) => sel[r.id]).map((r) => ({
              pedido_id: guardado.id, rebanada_id: r.id, nombre: r.nombre, precio: r.precio, cantidad: sel[r.id],
            }))));
          } catch (err) {
            if (!id) await q(() => sb.from("pedidos").delete().eq("id", guardado.id)).catch(() => {});
            throw err;
          }
        } else if (!conPiezas && id && !esWeb && (p.piezas || []).length) {
          await q(() => sb.from("pedido_items").delete().eq("pedido_id", id)); // dejó de ser de rebanadas
        }
        // El pedido ya quedó guardado; si el correo falla, solo se avisa
        if (avisarCorreo) resultadoCorreo = await enviarCorreoEstado(id, fila.estado);
      });
      borrador.limpiar();
      if (resultadoCorreo && !resultadoCorreo.ok) toast(`Pedido guardado. ${resultadoCorreo.texto}`, { error: true, duracion: 8000 });
      else toast(`${id ? "Pedido guardado" : "Pedido agregado"}${resultadoCorreo ? `. ${textoCorreo(resultadoCorreo)}` : ""}`);
      location.hash = `#/pedidos/calendario?mes=${fila.fecha.slice(0, 7)}&dia=${fila.fecha}`;
    } catch (err) { toast(err.message, { error: true }); }
  });

  ctx.main.addEventListener("click", async (e) => {
    if (e.target.closest('[data-accion="copiar-seguimiento"]')) {
      try { await navigator.clipboard.writeText(urlSeguimiento(p)); toast("Enlace copiado"); }
      catch { toast(urlSeguimiento(p), { duracion: 8000 }); }
      return;
    }
    const f = e.target.closest("[data-flujo]");
    if (f) {
      const accion = acciones(p).find((x) => x.a === f.dataset.flujo);
      // Se vuelve a abrir la pantalla con el enrutador (contenedor nuevo): si se pintara aquí encima, quedarían
      // dos escuchas de clic y la siguiente acción abriría dos hojas
      if (accion && (await ejecutarAccion(p, accion)) && ctx.vigente()) window.dispatchEvent(new HashChangeEvent("hashchange"));
      return;
    }
    if (!e.target.closest('[data-accion="borrar"]')) return;
    const si = await confirmar({
      titulo: "¿Borrar este pedido?",
      texto: "Si el cliente canceló, mejor usa “Cancelar”: así queda en tu historial y se devuelven las rebanadas al inventario. Borrarlo no se puede deshacer.",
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
