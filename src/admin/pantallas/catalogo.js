// Catálogo: productos y categorías. Las páginas del catálogo son estáticas: después de guardar,
// la dueña publica el sitio con «Publicar cambios» (ver lib/publicar.js).
import { sb, q, urlFoto } from "../lib/sb.js";
import { $, esc, dinero, toast, confirmar, abrirHoja, ocupado, esqueletos, errorConReintento, leerFormulario, marcarErrores, interruptor } from "../lib/ui.js";
import { vincularBorrador } from "../lib/borradores.js";
import { campoFoto, activarCampoFoto } from "../lib/fotos.js";
import { asa, activarOrden } from "../lib/ordenar.js";
import { marcarCambio, montarBarra } from "../lib/publicar.js";
import { editorLista, activarEditores, leerEditor } from "../lib/opciones.js";
import { validarOpciones, normalizarPresentaciones, normalizarSabores, precioDesdeDe } from "../../js/comun/presentaciones.mjs";

const RE_SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const slugify = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/&/g, " y ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

const pestanas = (activa) => `<div class="pestanas" role="tablist" aria-label="Catálogo">
  <a href="#/catalogo" role="tab" aria-selected="${activa === "productos"}">Productos</a>
  <a href="#/catalogo/categorias" role="tab" aria-selected="${activa === "categorias"}">Categorías</a>
</div>`;

// ----------------------------------------------------------------------------- Productos
export async function productos(ctx) {
  ctx.titulo("Catálogo");
  const cat = ctx.query.cat || "";
  const busqueda = ctx.query.q || "";
  ctx.main.innerHTML = `
    ${pestanas("productos")}
    <div id="barra-publicar"></div>
    <label class="campo" style="margin-bottom:10px"><span class="sr-only">Buscar producto</span>
      <input class="entrada" type="search" id="buscar" placeholder="Buscar producto…" value="${esc(busqueda)}" enterkeyhint="search"></label>
    <div class="filtros" role="group" aria-label="Categoría" id="filtro-cat"></div>
    <div id="lista-productos">${esqueletos(6)}</div>
    <a class="btn rosa flotante" href="#/catalogo/producto/nuevo${cat ? `?cat=${esc(cat)}` : ""}"><i class="fa fa-plus"></i> Nuevo producto</a>`;
  const soltarBarra = montarBarra($("#barra-publicar", ctx.main));
  const caja = $("#lista-productos", ctx.main);
  let soltarOrden = null;
  let datos = null;

  const ir = (c, b) => {
    const p = new URLSearchParams();
    if (c) p.set("cat", c);
    if (b) p.set("q", b);
    history.replaceState(null, "", `#/catalogo${p.toString() ? `?${p}` : ""}`);
  };

  const pintar = () => {
    const c = ctx.query.cat || "";
    const b = slugify(ctx.query.q || "");
    $("#filtro-cat", ctx.main).innerHTML = `<button type="button" data-cat="" aria-pressed="${!c}">Todas</button>` +
      datos.categorias.map((x) => `<button type="button" data-cat="${esc(x.id)}" aria-pressed="${c === x.id}">${esc(x.nombre)}</button>`).join("");
    let lista = datos.productos;
    if (c) lista = lista.filter((p) => p.categoria_id === c);
    if (b) lista = lista.filter((p) => slugify(p.nombre).includes(b));
    if (soltarOrden) { soltarOrden(); soltarOrden = null; }
    if (!lista.length) {
      caja.innerHTML = `<div class="vacio"><i class="fa fa-search"></i><p>${b ? "No hay productos con ese nombre." : "Esta categoría no tiene productos."}</p></div>`;
      return;
    }
    const puedeOrdenar = c && !b;
    const fila = (p) => `
      <li class="fila ${p.visible ? "" : "oculta"}" data-id="${esc(p.id)}" data-orden="${esc(p.orden)}">
        ${puedeOrdenar ? asa(p.nombre) : ""}
        ${p.foto ? `<img class="foto" src="${esc(urlFoto(p.foto))}" alt="" loading="lazy" width="52" height="52">` : '<span class="foto" aria-hidden="true"></span>'}
        <a class="cuerpo" href="#/catalogo/producto/${esc(p.id)}" style="text-decoration:none;color:inherit">
          <div class="nombre">${esc(p.nombre)}</div>
          <div class="detalle">${esc(datos.nombreCat.get(p.categoria_id) || "")}${precioDesdeDe(p.presentaciones, p.precio_desde) != null ? ` · desde ${dinero(precioDesdeDe(p.presentaciones, p.precio_desde))}` : ""}</div>
          ${p.visible && !p.destacado ? "" : `<div style="margin-top:4px;display:flex;gap:4px">${p.visible ? "" : '<span class="chip gris">Oculto</span>'}${p.destacado ? '<span class="chip">Destacado</span>' : ""}</div>`}
        </a>
        <a class="btn-icono" href="#/catalogo/producto/${esc(p.id)}" aria-label="Editar ${esc(p.nombre)}"><i class="fa fa-chevron-right"></i></a>
      </li>`;
    caja.innerHTML = `${puedeOrdenar ? '' : c ? "" : '<p class="nota" style="margin-bottom:8px">Elige una categoría para cambiar el orden.</p>'}
      <ul class="lista" id="orden-productos">${lista.map(fila).join("")}</ul>
      <p class="nota" style="margin-top:8px">${lista.length} producto${lista.length === 1 ? "" : "s"}</p>`;
    if (puedeOrdenar) soltarOrden = activarOrden($("#orden-productos", caja), { tabla: "productos", alCambiar: marcarCambio });
  };

  const cargar = async () => {
    try {
      const [categorias, prods] = await Promise.all([
        q(() => sb.from("categorias").select("id, nombre, orden").order("orden").order("nombre")),
        q(() => sb.from("productos").select("id, nombre, categoria_id, foto, visible, destacado, orden, precio_desde, presentaciones").order("orden").order("nombre")),
      ]);
      if (!ctx.vigente()) return;
      const ordenCat = new Map(categorias.map((c, i) => [c.id, i]));
      prods.sort((a, b) => (ordenCat.get(a.categoria_id) - ordenCat.get(b.categoria_id)) || (a.orden - b.orden) || a.nombre.localeCompare(b.nombre));
      datos = { categorias, productos: prods, nombreCat: new Map(categorias.map((c) => [c.id, c.nombre])) };
      pintar();
    } catch (e) {
      if (ctx.vigente()) errorConReintento(caja, e, cargar);
    }
  };

  $("#filtro-cat", ctx.main).addEventListener("click", (e) => {
    const b = e.target.closest("[data-cat]");
    if (!b || !datos) return;
    ctx.query.cat = b.dataset.cat;
    ir(ctx.query.cat, ctx.query.q);
    pintar();
    $(".flotante", ctx.main).setAttribute("href", `#/catalogo/producto/nuevo${ctx.query.cat ? `?cat=${ctx.query.cat}` : ""}`);
  });
  let t;
  $("#buscar", ctx.main).addEventListener("input", (e) => {
    clearTimeout(t);
    t = setTimeout(() => { ctx.query.q = e.target.value; ir(ctx.query.cat, ctx.query.q); if (datos) pintar(); }, 200);
  });
  await cargar();
  return () => { soltarBarra(); if (soltarOrden) soltarOrden(); };
}

/** Pregunta qué hacer: ocultar (recomendado) o borrar. Devuelve "ocultar" | "borrar" | null. */
function elegirOcultarOBorrar({ titulo, texto }) {
  return new Promise((resolver) => {
    const { hoja, cerrar } = abrirHoja(`
      <h2>${esc(titulo)}</h2>
      <p>${esc(texto)}</p>
      <div style="display:grid;gap:10px">
        <button type="button" class="btn" data-r="ocultar" autofocus><i class="fa fa-eye-slash"></i> Ocultar (recomendado)</button>
        <button type="button" class="btn peligro" data-r="borrar"><i class="fa fa-trash"></i> Borrar para siempre</button>
        <button type="button" class="btn secundario" data-r="no">Cancelar</button>
      </div>`, { etiqueta: titulo, alCerrar: (v) => resolver(v || null) });
    hoja.addEventListener("click", (e) => { const b = e.target.closest("[data-r]"); if (b) cerrar(b.dataset.r === "no" ? null : b.dataset.r); });
  });
}

export async function formProducto(ctx) {
  const id = ctx.params.id;
  ctx.titulo(id ? "Editar producto" : "Nuevo producto");
  ctx.volver("#/catalogo");
  ctx.main.innerHTML = esqueletos(6);
  let p, categorias;
  try {
    [categorias, p] = await Promise.all([
      q(() => sb.from("categorias").select("id, nombre, slug").order("orden").order("nombre")),
      id ? q(() => sb.from("productos").select("*").eq("id", id)).then((r) => r[0]) : null,
    ]);
  } catch (e) { errorConReintento(ctx.main, e, () => formProducto(ctx)); return; }
  if (!ctx.vigente()) return;
  if (id && !p) { ctx.main.innerHTML = '<div class="vacio"><p>Este producto ya no existe.</p></div>'; return; }
  if (!categorias.length) { ctx.main.innerHTML = '<div class="vacio"><p>Primero crea una categoría.</p><p style="margin-top:12px"><a class="btn rosa chico" href="#/catalogo/categoria/nueva">Nueva categoría</a></p></div>'; return; }
  p = p || { nombre: "", descripcion: "", etiqueta: "", precio_desde: null, presentaciones: [], sabores: [], visible: true, destacado: false, foto: "", slug: "", categoria_id: ctx.query.cat || categorias[0].id };
  const presentacionesIniciales = (p.presentaciones || []).map((x) => ({ nombre: x.nombre, precio: String(x.precio) }));
  const slugCat = (cid) => (categorias.find((c) => c.id === cid) || {}).slug || "";

  ctx.main.innerHTML = `
    <div id="barra-publicar"></div>
    <form id="form-producto" novalidate>
      ${campoFoto({ ruta: p.foto || "", url: urlFoto(p.foto) })}
      <label class="campo"><span class="etiqueta">Nombre *</span>
        <input class="entrada" name="nombre" required maxlength="100" value="${esc(p.nombre)}"></label>
      <label class="campo"><span class="etiqueta">Categoría *</span>
        <select class="entrada" name="categoria_id">${categorias.map((c) => `<option value="${esc(c.id)}" ${c.id === p.categoria_id ? "selected" : ""}>${esc(c.nombre)}</option>`).join("")}</select></label>
      <label class="campo"><span class="etiqueta">Descripción</span>
        <textarea class="entrada" name="descripcion" maxlength="600">${esc(p.descripcion)}</textarea></label>
      <div class="dos-col">
        <label class="campo"><span class="etiqueta">Etiqueta</span>
          <input class="entrada" name="etiqueta" maxlength="24" placeholder="Ej. Nuevo" value="${esc(p.etiqueta || "")}"></label>
        <label class="campo"><span class="etiqueta">Precio desde</span>
          <span class="con-prefijo"><span>$</span><input class="entrada" name="precio_desde" type="number" min="0" step="1" inputmode="numeric" value="${esc(p.precio_desde ?? "")}"></span></label>
      </div>
      <p class="nota" style="margin:-6px 0 16px" id="nota-precio">Se muestra en el sitio como «Desde $…». Déjalo vacío para no mostrar precio.</p>
      ${editorLista({
        nombre: "presentaciones", etiqueta: "Presentaciones y precios", agregar: "Agregar presentación",
        ayuda: "Ej. «6 piezas» $345. Si agregas presentaciones, el sitio muestra «Desde» con la más barata y el cliente elige una.",
        campos: [{ clave: "nombre", etiqueta: "Presentación", placeholder: "Ej. 6 piezas", max: 60 }, { clave: "precio", etiqueta: "Precio", tipo: "precio" }],
        valores: presentacionesIniciales,
      })}
      ${editorLista({
        nombre: "sabores", etiqueta: "Sabores", agregar: "Agregar sabor",
        ayuda: "Opcional. Con dos o más, el cliente elige uno al pedir por WhatsApp.",
        campos: [{ clave: "sabor", etiqueta: "Sabor", placeholder: "Ej. Red velvet", max: 80 }],
        valores: p.sabores || [],
      })}
      <div class="tarjeta" style="margin-bottom:16px">
        <div class="opcion"><span class="texto-opcion">Mostrar en el catálogo<small>Oculto: su página lleva a la categoría hasta que lo vuelvas a mostrar.</small></span>${interruptor({ nombre: "visible", marcado: p.visible, etiqueta: "Mostrar en el catálogo" })}</div>
        <div class="opcion"><span class="texto-opcion">Destacado<small>Aparece con un corazón y en «Los favoritos» de Inicio</small></span>${interruptor({ nombre: "destacado", marcado: p.destacado, etiqueta: "Destacado" })}</div>
      </div>
      <details class="avanzado" ${id ? "" : "hidden"}>
        <summary>Dirección web</summary>
        <label class="campo"><span class="etiqueta">corazondcoco.com/catalogo/<span id="slug-cat">${esc(slugCat(p.categoria_id))}</span>/</span>
          <input class="entrada" name="slug" maxlength="80" autocapitalize="off" autocorrect="off" spellcheck="false" value="${esc(p.slug || "")}">
          <span class="ayuda">Normalmente no hace falta cambiarla. Si la cambias, la dirección anterior lleva sola a la nueva.</span></label>
      </details>
      ${id ? `<button type="button" class="btn peligro chico" data-accion="quitar" style="margin-bottom:8px"><i class="fa fa-eye-slash"></i> Ocultar o borrar</button>` : ""}
      <div class="acciones-form">
        <a class="btn secundario" href="#/catalogo">Cancelar</a>
        <button class="btn" type="submit">Guardar</button>
      </div>
    </form>`;
  const soltarBarra = montarBarra($("#barra-publicar", ctx.main));
  const form = $("#form-producto", ctx.main);
  const validar = (d) => {
    const errores = {};
    if (!d.nombre.trim()) errores.nombre = "Escribe el nombre.";
    if (id && !RE_SLUG.test(d.slug || "")) errores.slug = "Solo minúsculas, números y guiones (ej. pastel-de-fresa).";
    if (d.precio_desde !== "" && Number(d.precio_desde) < 0) errores.precio_desde = "No puede ser negativo.";
    if (!d.foto) errores.foto = "Agrega una foto del producto.";
    Object.assign(errores, validarOpciones(leerEditor(d.presentaciones), leerEditor(d.sabores)));
    return errores;
  };
  const borrador = vincularBorrador(form, `producto:${id || "nuevo"}`, { validar });
  activarCampoFoto(form, { carpeta: "productos", nombreDe: () => form.nombre.value || "producto" });
  activarEditores(form);
  // Con presentaciones, «Precio desde» se calcula solo: el campo manual se apaga
  const revisarPrecio = () => {
    const hay = normalizarPresentaciones(leerEditor(form.presentaciones.value)).length > 0;
    form.precio_desde.readOnly = hay;
    $("#nota-precio", form).textContent = hay
      ? "Con presentaciones, «Desde $…» se calcula solo con la más barata."
      : "Se muestra en el sitio como «Desde $…». Déjalo vacío para no mostrar precio.";
  };
  form.addEventListener("input", revisarPrecio);
  form.addEventListener("borrador-restaurado", revisarPrecio);
  revisarPrecio();
  form.categoria_id.addEventListener("change", () => { $("#slug-cat", form).textContent = slugCat(form.categoria_id.value); });
  if (form.slug) form.slug.addEventListener("blur", () => { form.slug.value = slugify(form.slug.value); });

  const guardar = async (cambios, boton, mensaje) => {
    await ocupado(boton, () => q(() => (id ? sb.from("productos").update(cambios).eq("id", id) : sb.from("productos").insert(cambios))));
    borrador.limpiar();
    marcarCambio();
    toast(mensaje);
  };

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const d = leerFormulario(form);
    const errores = validar(d);
    if (errores.foto) toast(errores.foto, { error: true });
    if (!marcarErrores(form, errores)) return;
    const fila = {
      nombre: d.nombre.trim(), categoria_id: d.categoria_id, descripcion: d.descripcion.trim(), etiqueta: d.etiqueta.trim() || null,
      precio_desde: d.precio_desde === "" ? null : Number(d.precio_desde), visible: d.visible, destacado: d.destacado, foto: d.foto,
      presentaciones: normalizarPresentaciones(leerEditor(d.presentaciones)), sabores: normalizarSabores(leerEditor(d.sabores)),
    };
    if (id) {
      fila.slug = d.slug;
      if (d.slug !== p.slug || d.categoria_id !== p.categoria_id) {
        const si = await confirmar({ titulo: "¿Cambiar la dirección web?", texto: "Los enlaces que ya compartiste seguirán funcionando: llevarán a la dirección nueva.", si: "Sí, cambiar" });
        if (!si) return;
      }
    } else {
      const ultimos = await ocupado(form.querySelector("[type=submit]"), () => q(() => sb.from("productos").select("orden").eq("categoria_id", d.categoria_id).order("orden", { ascending: false }).limit(1))).catch(() => []);
      fila.orden = ((ultimos[0] && ultimos[0].orden) || 0) + 10;
    }
    try {
      await guardar(fila, form.querySelector("[type=submit]"), "Guardado. Toca «Publicar cambios» cuando quieras verlo en el sitio.");
      location.hash = `#/catalogo?cat=${fila.categoria_id}`;
    } catch (err) { toast(err.message, { error: true }); }
  });

  form.addEventListener("click", async (e) => {
    if (!e.target.closest('[data-accion="quitar"]')) return;
    const r = await elegirOcultarOBorrar({
      titulo: `¿Quitar “${p.nombre}” del catálogo?`,
      texto: "Si lo ocultas, puedes volver a mostrarlo cuando quieras. Si lo borras, se pierde y su página llevará a la categoría.",
    });
    try {
      if (r === "ocultar") {
        await guardar({ visible: false }, e.target.closest("button"), "Producto oculto. Toca «Publicar cambios» para quitarlo del sitio.");
        location.hash = `#/catalogo?cat=${p.categoria_id}`;
      }
      if (r === "borrar") {
        const seguro = await confirmar({ titulo: "¿Seguro que quieres borrarlo?", texto: "No se puede deshacer.", si: "Borrar", peligro: true });
        if (!seguro) return;
        await q(() => sb.from("productos").delete().eq("id", id));
        borrador.limpiar();
        marcarCambio();
        toast("Producto borrado. Toca «Publicar cambios» para quitarlo del sitio.");
        location.hash = `#/catalogo?cat=${p.categoria_id}`;
      }
    } catch (err) { toast(err.message, { error: true }); }
  });
  return () => { soltarBarra(); borrador.soltar(); };
}

// ----------------------------------------------------------------------------- Categorías
export async function categorias(ctx) {
  ctx.titulo("Catálogo");
  ctx.main.innerHTML = `
    ${pestanas("categorias")}
    <div id="barra-publicar"></div>
    <p class="subtitulo">El orden de aquí es el del catálogo del sitio. ¿Navidad u otra fecha especial? <a href="#/catalogo/categoria/nueva?temporada=1">Crear una temporada</a>.</p>
    <div id="lista-categorias">${esqueletos(4)}</div>
    <a class="btn rosa flotante" href="#/catalogo/categoria/nueva"><i class="fa fa-plus"></i> Nueva categoría</a>`;
  const soltarBarra = montarBarra($("#barra-publicar", ctx.main));
  const caja = $("#lista-categorias", ctx.main);
  let soltarOrden = null;
  const cargar = async () => {
    try {
      const [cats, prods, hoy] = await Promise.all([
        q(() => sb.from("categorias").select("id, nombre, visible, orden, slug, temporada, activa_desde, activa_hasta").order("orden").order("nombre")),
        q(() => sb.from("productos").select("categoria_id, visible")),
        q(() => sb.rpc("hoy_mx")),
      ]);
      if (!ctx.vigente()) return;
      const cuenta = (cid) => prods.filter((x) => x.categoria_id === cid).length;
      caja.innerHTML = cats.length ? `<ul class="lista" id="orden-categorias">${cats.map((c) => `
        <li class="fila ${c.visible ? "" : "oculta"}" data-id="${esc(c.id)}" data-orden="${esc(c.orden)}">
          ${asa(c.nombre)}
          <a class="cuerpo" href="#/catalogo/categoria/${esc(c.id)}" style="text-decoration:none;color:inherit">
            <div class="nombre">${esc(c.nombre)}</div>
            <div class="detalle">${cuenta(c.id)} producto${cuenta(c.id) === 1 ? "" : "s"} · /catalogo/${esc(c.slug)}</div>
            ${chipsCategoria(c, hoy)}
          </a>
          <a class="btn-icono" href="#/catalogo/categoria/${esc(c.id)}" aria-label="Editar ${esc(c.nombre)}"><i class="fa fa-chevron-right"></i></a>
        </li>`).join("")}</ul>` : '<div class="vacio"><p>No hay categorías.</p></div>';
      if (soltarOrden) soltarOrden();
      if (cats.length) soltarOrden = activarOrden($("#orden-categorias", caja), { tabla: "categorias", alCambiar: marcarCambio });
    } catch (e) {
      if (ctx.vigente()) errorConReintento(caja, e, cargar);
    }
  };
  await cargar();
  return () => { soltarBarra(); if (soltarOrden) soltarOrden(); };
}

/** "2026-12-24" -> "24 dic 2026" */
const fechaCorta = (f) => new Date(`${f}T12:00:00`).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" }).replace(".", "");

/** Estado de una temporada en palabras: { texto, clase } */
function estadoTemporada(c, hoy) {
  if (!c.visible) return { texto: "Apagada", clase: "gris" };
  if (c.activa_desde && c.activa_desde > hoy) return { texto: `Empieza el ${fechaCorta(c.activa_desde)}`, clase: "gris" };
  if (c.activa_hasta && c.activa_hasta < hoy) return { texto: "Terminó", clase: "gris" };
  return { texto: c.activa_hasta ? `Activa hasta el ${fechaCorta(c.activa_hasta)}` : "Activa", clase: "verde" };
}
const chipsCategoria = (c, hoy) => {
  if (c.temporada) {
    const e = estadoTemporada(c, hoy);
    return `<div style="margin-top:4px;display:flex;gap:4px;flex-wrap:wrap"><span class="chip">Temporada</span><span class="chip ${e.clase}">${esc(e.texto)}</span></div>`;
  }
  return c.visible ? "" : '<div style="margin-top:4px"><span class="chip gris">Oculta</span></div>';
};

export async function formCategoria(ctx) {
  const id = ctx.params.id;
  ctx.titulo(id ? "Editar categoría" : "Nueva categoría");
  ctx.volver("#/catalogo/categorias");
  ctx.main.innerHTML = esqueletos(4);
  let c = { nombre: "", intro: "", h1: "", titulo_seo: "", descripcion_seo: "", visible: true, slug: "",
    temporada: ctx.query.temporada === "1", activa_desde: null, activa_hasta: null, mostrar_en_inicio: ctx.query.temporada === "1", texto_inicio: "" };
  let productosEn = 0;
  if (id) {
    try {
      const [filas, prods] = await Promise.all([
        q(() => sb.from("categorias").select("*").eq("id", id)),
        q(() => sb.from("productos").select("id").eq("categoria_id", id)),
      ]);
      if (!filas.length) { ctx.main.innerHTML = '<div class="vacio"><p>Esta categoría ya no existe.</p></div>'; return; }
      c = filas[0];
      productosEn = prods.length;
    } catch (e) { errorConReintento(ctx.main, e, () => formCategoria(ctx)); return; }
  }
  if (!ctx.vigente()) return;

  ctx.main.innerHTML = `
    <div id="barra-publicar"></div>
    <form id="form-categoria" novalidate>
      <label class="campo"><span class="etiqueta">Nombre *</span>
        <input class="entrada" name="nombre" required maxlength="60" value="${esc(c.nombre)}"></label>
      <label class="campo"><span class="etiqueta">Texto de presentación</span>
        <textarea class="entrada" name="intro" maxlength="600" placeholder="Aparece arriba en la página de la categoría">${esc(c.intro || "")}</textarea></label>
      <div class="tarjeta" style="margin-bottom:16px">
        <div class="opcion"><span class="texto-opcion">Mostrar en el catálogo<small>Apagado: desaparece del sitio y sus páginas llevan al catálogo.</small></span>${interruptor({ nombre: "visible", marcado: c.visible, etiqueta: "Mostrar en el catálogo" })}</div>
        <div class="opcion"><span class="texto-opcion">Es de temporada<small>Para Navidad, Día de las madres… Se muestra solo entre las fechas que elijas.</small></span>${interruptor({ nombre: "temporada", marcado: c.temporada, etiqueta: "Es de temporada" })}</div>
      </div>
      <fieldset class="tarjeta" id="campos-temporada" style="margin-bottom:16px;border:0" ${c.temporada ? "" : "hidden"}>
        <legend class="etiqueta" style="padding-top:12px">Temporada</legend>
        <div class="dos-col">
          <label class="campo"><span class="etiqueta">Desde</span>
            <input class="entrada" type="date" name="activa_desde" value="${esc(c.activa_desde || "")}"></label>
          <label class="campo"><span class="etiqueta">Hasta</span>
            <input class="entrada" type="date" name="activa_hasta" value="${esc(c.activa_hasta || "")}"></label>
        </div>
        <p class="nota" style="margin:-6px 0 12px">Las dos fechas son opcionales. Sin «Desde» empieza en cuanto publiques; el día después de «Hasta» se oculta sola y el sitio se actualiza solo.</p>
        <div class="opcion"><span class="texto-opcion">Mostrar en Inicio<small>Un bloque en la página principal con hasta 6 productos (los destacados primero).</small></span>${interruptor({ nombre: "mostrar_en_inicio", marcado: c.mostrar_en_inicio, etiqueta: "Mostrar en Inicio" })}</div>
        <label class="campo" style="margin-top:8px"><span class="etiqueta">Texto en Inicio</span>
          <textarea class="entrada" name="texto_inicio" maxlength="300" style="min-height:72px" placeholder="Ej. Postres para tu mesa de Navidad. Apártalos con anticipación.">${esc(c.texto_inicio || "")}</textarea></label>
      </fieldset>
      <details class="avanzado">
        <summary>Textos para Google</summary>
        <label class="campo"><span class="etiqueta">Título grande de la página</span>
          <input class="entrada" name="h1" maxlength="80" value="${esc(c.h1 || "")}" placeholder="${esc(c.nombre || "Pasteles")} en Cosamaloapan"></label>
        <label class="campo"><span class="etiqueta">Título en Google</span>
          <input class="entrada" name="titulo_seo" maxlength="70" value="${esc(c.titulo_seo || "")}">
          <span class="ayuda">Hasta 60 caracteres se ven completos.</span></label>
        <label class="campo"><span class="etiqueta">Descripción en Google</span>
          <textarea class="entrada" name="descripcion_seo" maxlength="170" style="min-height:72px">${esc(c.descripcion_seo || "")}</textarea>
          <span class="ayuda">Hasta 155 caracteres se ven completos.</span></label>
      </details>
      <details class="avanzado" ${id ? "" : "hidden"}>
        <summary>Dirección web</summary>
        <label class="campo"><span class="etiqueta">corazondcoco.com/catalogo/</span>
          <input class="entrada" name="slug" maxlength="60" autocapitalize="off" autocorrect="off" spellcheck="false" value="${esc(c.slug || "")}">
          <span class="ayuda">Si la cambias, las direcciones anteriores (de la categoría y sus productos) llevan solas a las nuevas.</span></label>
      </details>
      ${id ? `<button type="button" class="btn peligro chico" data-accion="quitar" style="margin-bottom:8px"><i class="fa fa-eye-slash"></i> Ocultar o borrar</button>` : ""}
      <div class="acciones-form">
        <a class="btn secundario" href="#/catalogo/categorias">Cancelar</a>
        <button class="btn" type="submit">Guardar</button>
      </div>
    </form>`;
  const soltarBarra = montarBarra($("#barra-publicar", ctx.main));
  const form = $("#form-categoria", ctx.main);
  const validar = (d) => {
    const errores = {};
    if (!d.nombre.trim()) errores.nombre = "Escribe el nombre.";
    if (id && !RE_SLUG.test(d.slug || "")) errores.slug = "Solo minúsculas, números y guiones (ej. pasteles-de-boda).";
    if (d.temporada && d.activa_desde && d.activa_hasta && d.activa_hasta < d.activa_desde) errores.activa_hasta = "Debe ser después de «Desde».";
    return errores;
  };
  const borrador = vincularBorrador(form, `categoria:${id || "nueva"}`, { validar });
  if (form.slug) form.slug.addEventListener("blur", () => { form.slug.value = slugify(form.slug.value); });
  const camposTemporada = $("#campos-temporada", form);
  const mostrarTemporada = () => { camposTemporada.hidden = !form.temporada.checked; };
  form.temporada.addEventListener("change", mostrarTemporada);
  form.addEventListener("borrador-restaurado", mostrarTemporada);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const d = leerFormulario(form);
    if (!marcarErrores(form, validar(d))) return;
    const fila = {
      nombre: d.nombre.trim(), intro: d.intro.trim() || null, h1: d.h1.trim() || null,
      titulo_seo: d.titulo_seo.trim() || null, descripcion_seo: d.descripcion_seo.trim() || null, visible: d.visible,
      temporada: d.temporada,
      activa_desde: d.temporada ? d.activa_desde || null : null,
      activa_hasta: d.temporada ? d.activa_hasta || null : null,
      mostrar_en_inicio: d.temporada && d.mostrar_en_inicio,
      texto_inicio: d.temporada ? d.texto_inicio.trim() || null : null,
    };
    if (id) {
      fila.slug = d.slug;
      if (d.slug !== c.slug && !(await confirmar({ titulo: "¿Cambiar la dirección web?", texto: "Los enlaces viejos de la categoría y de sus productos seguirán funcionando.", si: "Sí, cambiar" }))) return;
    } else {
      const ultimas = await ocupado(form.querySelector("[type=submit]"), () => q(() => sb.from("categorias").select("orden").order("orden", { ascending: false }).limit(1))).catch(() => []);
      fila.orden = ((ultimas[0] && ultimas[0].orden) || 0) + 10;
    }
    try {
      await ocupado(form.querySelector("[type=submit]"), () => q(() => (id ? sb.from("categorias").update(fila).eq("id", id) : sb.from("categorias").insert(fila))));
      borrador.limpiar();
      marcarCambio();
      toast("Guardado. Toca «Publicar cambios» cuando quieras verlo en el sitio.");
      location.hash = "#/catalogo/categorias";
    } catch (err) { toast(err.message, { error: true }); }
  });

  form.addEventListener("click", async (e) => {
    if (!e.target.closest('[data-accion="quitar"]')) return;
    if (productosEn) {
      const si = await confirmar({
        titulo: "¿Ocultar la categoría?",
        texto: `Tiene ${productosEn} producto${productosEn === 1 ? "" : "s"}, así que no se puede borrar. Puedes ocultarla: desaparece del catálogo y la puedes volver a mostrar después.`,
        si: "Ocultar",
      });
      if (!si) return;
      try {
        await q(() => sb.from("categorias").update({ visible: false }).eq("id", id));
        borrador.limpiar(); marcarCambio(); toast("Categoría oculta. Toca «Publicar cambios» para quitarla del sitio.");
        location.hash = "#/catalogo/categorias";
      } catch (err) { toast(err.message, { error: true }); }
      return;
    }
    const r = await elegirOcultarOBorrar({ titulo: `¿Quitar “${c.nombre}”?`, texto: "Está vacía. Puedes ocultarla o borrarla para siempre." });
    try {
      if (r === "ocultar") await q(() => sb.from("categorias").update({ visible: false }).eq("id", id));
      if (r === "borrar") await q(() => sb.from("categorias").delete().eq("id", id));
      if (r) { borrador.limpiar(); marcarCambio(); toast(r === "borrar" ? "Categoría borrada." : "Categoría oculta."); location.hash = "#/catalogo/categorias"; }
    } catch (err) { toast(err.message, { error: true }); }
  });
  return () => { soltarBarra(); borrador.soltar(); };
}
