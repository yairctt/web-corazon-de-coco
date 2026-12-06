// Inicio "Hoy": pedidos nuevos por revisar, rebanadas ("En el menú hoy" e inventario − / +), entregas de hoy y
// mañana y accesos rápidos.
import { sb, q, urlFoto } from "../lib/sb.js";
import { $, esc, dinero, toast, esqueletos, errorConReintento, interruptor, abrirHoja, ocupado, controlarBoton } from "../lib/ui.js";
import { tarjetaPedido, activarEntregar, SELECT_PEDIDO } from "./pedidos.js";
import { activarFlujo, marcarVistos } from "../lib/flujo.js";
import { firmarFotos, activarReferencias } from "../lib/referencias.js";
import { hojaCerrar } from "./ajustes.js";
import { avisoHoy } from "./avisos.js";
import { hoyMx, sumarDias, etiquetaLarga } from "../../js/comun/fechas.mjs";
import { fechaCorta } from "../../js/comun/sitio.mjs";

const NIVEL = { disponible: ["Disponible", "si"], ultimas: ["¡Últimas piezas!", "ultimas"], agotado: ["Agotado", "no"] };

export async function inicio(ctx) {
  ctx.titulo("Hoy");
  const hoy = hoyMx();
  const h = new Date().getHours();
  ctx.main.innerHTML = `
    <p class="saludo">${h < 12 ? "Buenos días" : h < 19 ? "Buenas tardes" : "Buenas noches"}</p>
    <p class="subtitulo inicial">${esc(etiquetaLarga(hoy))}</p>
    <div id="aviso-cerrado"></div>
    <div id="aviso-push-caja"></div>
    <section class="seccion bandeja-nuevos" id="nuevos" aria-labelledby="t-nuevos" hidden>
      <h2 class="titulo-seccion" id="t-nuevos"><i class="fa fa-bell"></i> Pedidos nuevos <span class="contador" id="cuenta-nuevos"></span> <a class="extra" href="#/pedidos?filtro=nuevos">Ver todos</a></h2>
      <div id="lista-nuevos"></div>
    </section>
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
  const ocultarAgotadas = () => !!(ajustes && ajustes.ocultar_rebanadas_agotadas);
  const pintarCerrado = () => {
    const caja = $("#aviso-cerrado", ctx.main);
    $("#texto-cerrar", ctx.main).textContent = ajustes && ajustes.cerrado ? "Volver a abrir" : "Cerrar temporalmente";
    caja.innerHTML = ajustes && ajustes.cerrado
      ? `<div class="aviso rojo" role="status"><i class="fa fa-moon-o"></i><span><strong>Estás cerrada temporalmente.</strong> El sitio avisa que no se toman pedidos${ajustes.cerrado_hasta ? ` hasta el ${esc(fechaCorta(ajustes.cerrado_hasta))}` : ""}. <button type="button" class="btn-texto" data-accion="cerrar">Volver a abrir</button></span></div>`
      : "";
  };

  // --- Pedidos nuevos (Aceptar / No aceptar en un toque; luego el mensaje de WhatsApp)
  const cajaNuevos = $("#lista-nuevos", ctx.main);
  let nuevos = [];
  const cargarNuevos = async () => {
    try {
      nuevos = await q(() => sb.from("pedidos").select(SELECT_PEDIDO).eq("estado", "nuevo").order("creado_en").limit(20));
      if (!ctx.vigente()) return;
      $("#nuevos", ctx.main).hidden = !nuevos.length;
      $("#cuenta-nuevos", ctx.main).textContent = nuevos.length;
      cajaNuevos.innerHTML = nuevos.map((p) => tarjetaPedido(p, { conFecha: true, conFotos: true })).join("");
      firmarFotos(cajaNuevos);
      marcarVistos(nuevos);
      document.dispatchEvent(new CustomEvent("cdc:nuevos", { detail: nuevos.length }));
    } catch { /* si falla, la bandeja no aparece; el resto de "Hoy" sigue */ }
  };
  activarFlujo(cajaNuevos, (id) => nuevos.find((p) => p.id === id), () => { cargarNuevos(); cargarEntregas(); cargarRebanadas(); });
  activarReferencias(cajaNuevos, (id) => nuevos.find((p) => p.id === id));

  // --- Rebanadas: "En el menú hoy" (interruptor: apagada = no aparece en el sitio) e inventario con − / +
  //     (ventas en tienda), que decide lo que ve el cliente: Disponible / ¡Últimas piezas! / Agotado
  const cajaRebanadas = $("#rebanadas-hoy", ctx.main);
  let rebanadas = [];
  const filaRebanada = (r) => {
    const oculta = !r.disponible || (r.nivel === "agotado" && ocultarAgotadas());
    const [texto, clase] = !r.disponible ? ["Fuera del menú (no sale en el sitio)", "fuera"]
      : oculta ? ["Agotada (oculta en el sitio)", "no"] : NIVEL[r.nivel] || NIVEL.disponible;
    return `
      <li class="fila fila-rebanada ${r.disponible ? "" : "fuera-menu"}" data-fila="${esc(r.id)}">
        ${r.foto ? `<img class="foto" src="${esc(urlFoto(r.foto))}" alt="" loading="lazy" width="52" height="52">` : '<span class="foto" aria-hidden="true"></span>'}
        <div class="cuerpo">
          <div class="nombre">${esc(r.nombre)}</div>
          <div class="estado-rebanada ${clase}" id="estado-${esc(r.id)}">${texto} · ${dinero(r.precio)}</div>
          <div class="stepper stock" role="group" aria-label="Piezas de ${esc(r.nombre)}">
            <button type="button" class="btn-icono" data-stock="-1" data-id="${esc(r.id)}" aria-label="Vendí una de ${esc(r.nombre)}" ${r.stock == null || r.stock === 0 ? "disabled" : ""}><i class="fa fa-minus"></i></button>
            <button type="button" class="cantidad-boton" data-fijar="${esc(r.id)}" aria-label="Piezas de ${esc(r.nombre)}: ${r.stock == null ? "sin contar" : r.stock}. Tocar para cambiar">${r.stock == null ? "Contar" : `${r.stock} pz`}</button>
            <button type="button" class="btn-icono" data-stock="1" data-id="${esc(r.id)}" aria-label="Agregar una de ${esc(r.nombre)}"><i class="fa fa-plus"></i></button>
          </div>
        </div>
        ${interruptor({ marcado: r.disponible, etiqueta: `${r.nombre}: en el menú hoy`, datos: `data-rebanada="${esc(r.id)}" data-nombre="${esc(r.nombre)}" aria-describedby="estado-${esc(r.id)}"` })}
      </li>`;
  };
  const resumen = () => {
    const enMenu = rebanadas.filter((r) => r.disponible).length;
    const el = $("#resumen-rebanadas", ctx.main);
    if (el) el.textContent = `${enMenu} de ${rebanadas.length} en el menú hoy. El interruptor decide si la rebanada sale en el sitio; con − y + llevas las piezas y el cliente ve “Disponible”, “¡Últimas piezas!” (2 o menos) o “Agotado” (0)${ocultarAgotadas() ? ". Las agotadas se ocultan (Ajustes)" : ""}.`;
  };
  const cargarRebanadas = async () => {
    try {
      rebanadas = await q(() => sb.from("rebanadas").select("id, nombre, precio, foto, disponible, stock, nivel").eq("publicada", true).order("orden").order("nombre"));
      if (!ctx.vigente()) return;
      if (!rebanadas.length) {
        cajaRebanadas.innerHTML = `<div class="vacio"><i class="fa fa-birthday-cake"></i><p>No hay rebanadas publicadas.</p><p style="margin-top:12px"><a class="btn rosa chico" href="#/rebanadas/nueva">Agregar rebanada</a></p></div>`;
        return;
      }
      cajaRebanadas.innerHTML = `<p class="nota" style="margin-bottom:8px" id="resumen-rebanadas"></p><ul class="lista">${rebanadas.map(filaRebanada).join("")}</ul>`;
      resumen();
    } catch (e) {
      if (ctx.vigente()) errorConReintento(cajaRebanadas, e, cargarRebanadas);
    }
  };
  const repintarRebanada = async (id) => {
    const [r] = await q(() => sb.from("rebanadas").select("id, nombre, precio, foto, disponible, stock, nivel").eq("id", id));
    const i = rebanadas.findIndex((x) => x.id === id);
    if (!r || i < 0) return;
    rebanadas[i] = r;
    const li = cajaRebanadas.querySelector(`[data-fila="${id}"]`);
    if (li) { li.outerHTML = filaRebanada(r); resumen(); }
    return r;
  };
  const cambiarDisponible = async (input, valor) => {
    const { rebanada: id, nombre } = input.dataset;
    input.checked = valor;
    input.disabled = true;
    try {
      await q(() => sb.from("rebanadas").update({ disponible: valor }).eq("id", id));
      await repintarRebanada(id);
      toast(`${nombre}: ${valor ? "en el menú, ya sale en el sitio" : "fuera del menú, ya no sale en el sitio"}`, {
        accion: "Deshacer",
        alAccion: () => { const otro = cajaRebanadas.querySelector(`[data-rebanada="${id}"]`); if (otro) cambiarDisponible(otro, !valor); },
      });
    } catch (e) {
      input.checked = !valor;
      input.disabled = false;
      toast(e.message, { error: true });
    }
  };
  cajaRebanadas.addEventListener("change", (e) => {
    const input = e.target.closest("[data-rebanada]");
    if (input) cambiarDisponible(input, input.checked);
  });
  cajaRebanadas.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-stock]");
    if (b) {
      const id = b.dataset.id, delta = Number(b.dataset.stock);
      try {
        await ocupado(b, () => q(() => sb.rpc("ajustar_stock", { p_rebanada: id, p_delta: delta, p_motivo: delta < 0 ? "venta_tienda" : "ajuste" })));
        const r = await repintarRebanada(id);
        if (r && r.stock === 0 && r.disponible) toast(`${r.nombre}: se terminaron. ${ocultarAgotadas() ? "Ya no sale en el sitio." : "En el sitio ya sale “Agotado”."}`);
        else if (r && r.disponible && r.nivel === "ultimas" && delta < 0) toast(`${r.nombre}: quedan ${r.stock}. En el sitio sale “¡Últimas piezas!”.`);
        const otro = cajaRebanadas.querySelector(`[data-stock="${delta}"][data-id="${id}"]`);
        if (otro && !otro.disabled) otro.focus();
      } catch (err) { toast(err.message, { error: true }); }
      return;
    }
    const f = e.target.closest("[data-fijar]");
    if (f) {
      const r = rebanadas.find((x) => x.id === f.dataset.fijar);
      if (r && (await hojaFijar(r))) await repintarRebanada(r.id);
    }
  });

  // --- Entregas de hoy y mañana (con "Entregado" de un toque)
  const cajaEntregas = $("#entregas", ctx.main);
  let entregas = [];
  const cargarEntregas = async () => {
    try {
      entregas = await q(() => sb.from("pedidos").select(SELECT_PEDIDO)
        .gte("fecha", hoy).lte("fecha", sumarDias(hoy, 1)).not("estado", "in", "(cancelado,rechazado)")
        .order("fecha").order("hora", { nullsFirst: false }));
      if (!ctx.vigente()) return;
      const bloque = (dia, titulo) => {
        const delDia = entregas.filter((p) => p.fecha === dia);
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
  activarFlujo(cajaEntregas, (id) => entregas.find((p) => p.id === id), () => { cargarNuevos(); cargarEntregas(); });

  // --- Invitación a activar los avisos del teléfono ("Ahora no" la oculta en este teléfono)
  avisoHoy().then((html) => { if (ctx.vigente()) $("#aviso-push-caja", ctx.main).innerHTML = html; });
  ctx.main.addEventListener("click", (e) => {
    if (!e.target.closest('[data-accion="ocultar-aviso-push"]')) return;
    try { localStorage.setItem("cdc-panel-sin-aviso-push", "1"); } catch { /* nada */ }
    $("#aviso-push-caja", ctx.main).innerHTML = "";
  });

  // --- Cerrar temporalmente / volver a abrir
  ctx.main.addEventListener("click", async (e) => {
    if (!e.target.closest('[data-accion="cerrar"]')) return;
    const nuevosAjustes = await hojaCerrar(ajustes);
    if (nuevosAjustes) { ajustes = nuevosAjustes; pintarCerrado(); }
  });
  const cargarAjustes = async () => {
    try {
      ajustes = (await q(() => sb.from("ajustes").select("*").eq("id", 1)))[0];
      if (ctx.vigente()) pintarCerrado();
    } catch { /* el aviso es opcional */ }
  };

  // Las rebanadas esperan a los ajustes: "Ocultar rebanadas agotadas" cambia lo que dice cada fila
  await Promise.all([cargarNuevos(), cargarAjustes().then(cargarRebanadas), cargarEntregas()]);
}

/** Fijar cuántas piezas hay (o dejar de contar). Devuelve true si cambió. */
function hojaFijar(r) {
  return new Promise((resolver) => {
    const { hoja, cerrar } = abrirHoja(`
      <h2>Piezas de ${esc(r.nombre)}</h2>
      <p>¿Cuántas hay ahora? Con − y + las vas ajustando cuando vendes en tienda; los pedidos de la web las descuentan solos.</p>
      <form novalidate>
        <label class="campo"><span class="etiqueta">Piezas</span>
          <input class="entrada" name="cantidad" type="number" min="0" max="999" step="1" inputmode="numeric" value="${r.stock ?? ""}" autofocus></label>
        <div class="botones">
          ${r.stock != null ? '<button type="button" class="btn secundario" data-r="sin-contar">Dejar de contar</button>' : ""}
          <button type="submit" class="btn">Guardar</button>
        </div>
      </form>`, { etiqueta: `Piezas de ${r.nombre}`, alCerrar: (v) => resolver(v === true) });
    const form = hoja.querySelector("form");
    controlarBoton(form, {
      validar: (d) => { const n = Number(d.cantidad); return d.cantidad === "" || !Number.isInteger(n) || n < 0 || n > 999 ? { cantidad: "Escribe un número de 0 a 999." } : {}; },
      hayCambios: () => form.cantidad.value !== String(r.stock ?? ""),
    });
    form.cantidad.focus();
    const guardar = async (cantidad, boton) => {
      try {
        await ocupado(boton, () => q(() => sb.rpc("fijar_stock", { p_rebanada: r.id, p_cantidad: cantidad })));
        toast(cantidad == null ? `${r.nombre}: ya no se cuentan las piezas` : `${r.nombre}: ${cantidad} piezas`);
        cerrar(true);
      } catch (err) { toast(err.message, { error: true }); }
    };
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const n = Number(form.cantidad.value);
      if (form.cantidad.value === "" || !Number.isInteger(n) || n < 0 || n > 999) { toast("Escribe un número de 0 a 999.", { error: true }); return; }
      guardar(n, form.querySelector("[type=submit]"));
    });
    const sinContar = hoja.querySelector('[data-r="sin-contar"]');
    if (sinContar) sinContar.addEventListener("click", () => guardar(null, sinContar));
  });
}
