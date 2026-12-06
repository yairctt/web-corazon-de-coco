// Promociones: aparecen solas en el sitio entre su fecha de inicio y de fin. Vista previa tal como se verá.
import { sb, q, urlFoto } from "../lib/sb.js";
import { $, esc, toast, confirmar, ocupado, esqueletos, errorConReintento, leerFormulario, marcarErrores, interruptor, momento } from "../lib/ui.js";
import { vincularBorrador } from "../lib/borradores.js";
import { campoFoto, activarCampoFoto } from "../lib/fotos.js";
import { asa, activarOrden } from "../lib/ordenar.js";
import { htmlPromos } from "../../js/comun/sitio.mjs";

/** Estado de una promo para mostrar en la lista. */
function estadoPromo(p, ahora = Date.now()) {
  if (!p.activa) return { texto: "Pausada", chip: "gris" };
  if (p.inicio && Date.parse(p.inicio) > ahora) return { texto: `Empieza ${momento(p.inicio)}`, chip: "ambar" };
  if (p.fin && Date.parse(p.fin) <= ahora) return { texto: "Terminó", chip: "gris" };
  return { texto: p.fin ? `En el sitio hasta ${momento(p.fin)}` : "En el sitio", chip: "verde" };
}

// <input type="datetime-local"> usa la hora del teléfono (la de Cosamaloapan)
const aLocal = (ts) => { if (!ts) return ""; const d = new Date(ts); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const deLocal = (v) => (v ? new Date(v).toISOString() : null);

export async function lista(ctx) {
  ctx.titulo("Promociones");
  ctx.volver("#/mas");
  ctx.main.innerHTML = `
    <p class="subtitulo">Se muestran solas en el inicio del sitio entre su fecha de inicio y de fin.</p>
    <div id="lista-promos">${esqueletos(3)}</div>
    <a class="btn rosa flotante" href="#/promos/nueva"><i class="fa fa-plus"></i> Nueva promoción</a>`;
  const caja = $("#lista-promos", ctx.main);
  let soltarOrden = null;
  const cargar = async () => {
    try {
      const filas = await q(() => sb.from("promociones").select("id, titulo, foto, inicio, fin, activa, orden").order("orden").order("inicio", { ascending: false }));
      if (!ctx.vigente()) return;
      if (!filas.length) { caja.innerHTML = '<div class="vacio"><i class="fa fa-bullhorn"></i><p>No hay promociones.</p></div>'; return; }
      caja.innerHTML = `<ul class="lista" id="orden-promos">${filas.map((p) => {
        const e = estadoPromo(p);
        return `<li class="fila" data-id="${esc(p.id)}" data-orden="${esc(p.orden)}">
          ${asa(p.titulo)}
          ${p.foto ? `<img class="foto" src="${esc(urlFoto(p.foto))}" alt="" loading="lazy" width="52" height="52">` : '<span class="foto" aria-hidden="true"></span>'}
          <a class="cuerpo" href="#/promos/${esc(p.id)}" style="text-decoration:none;color:inherit">
            <div class="nombre">${esc(p.titulo)}</div>
            <div style="margin-top:4px"><span class="chip ${e.chip}">${esc(e.texto)}</span></div>
          </a>
          <a class="btn-icono" href="#/promos/${esc(p.id)}" aria-label="Editar ${esc(p.titulo)}"><i class="fa fa-chevron-right"></i></a>
        </li>`;
      }).join("")}</ul>`;
      if (soltarOrden) soltarOrden();
      soltarOrden = activarOrden($("#orden-promos", caja), { tabla: "promociones" });
    } catch (e) {
      if (ctx.vigente()) errorConReintento(caja, e, cargar);
    }
  };
  await cargar();
  return () => soltarOrden && soltarOrden();
}

export async function formulario(ctx) {
  const id = ctx.params.id;
  ctx.titulo(id ? "Editar promoción" : "Nueva promoción");
  ctx.volver("#/promos");
  ctx.main.innerHTML = esqueletos(5);
  let p = { titulo: "", texto: "", foto: "", boton_texto: "", boton_url: "", inicio: new Date().toISOString(), fin: null, activa: true };
  if (id) {
    try {
      const filas = await q(() => sb.from("promociones").select("*").eq("id", id));
      if (!filas.length) { ctx.main.innerHTML = '<div class="vacio"><p>Esta promoción ya no existe.</p></div>'; return; }
      p = filas[0];
    } catch (e) { errorConReintento(ctx.main, e, () => formulario(ctx)); return; }
  }
  if (!ctx.vigente()) return;

  ctx.main.innerHTML = `
    <form id="form-promo" novalidate>
      ${campoFoto({ ruta: p.foto || "", url: urlFoto(p.foto), etiqueta: "Foto (opcional)" })}
      <label class="campo"><span class="etiqueta">Título *</span>
        <input class="entrada" name="titulo" required maxlength="80" value="${esc(p.titulo)}" placeholder="Ej. 2x1 en rebanadas los martes"></label>
      <label class="campo"><span class="etiqueta">Texto</span>
        <textarea class="entrada" name="texto" maxlength="300">${esc(p.texto)}</textarea></label>
      <div class="dos-col">
        <label class="campo"><span class="etiqueta">Texto del botón</span>
          <input class="entrada" name="boton_texto" maxlength="30" placeholder="Ej. Pedir ahora" value="${esc(p.boton_texto || "")}"></label>
        <label class="campo"><span class="etiqueta">El botón lleva a</span>
          <input class="entrada" name="boton_url" maxlength="300" autocapitalize="off" spellcheck="false" placeholder="/disenar" value="${esc(p.boton_url || "")}"></label>
      </div>
      <p class="nota" style="margin:-8px 0 16px">Una página del sitio (como <strong>/disenar</strong> o <strong>/catalogo</strong>) o un enlace que empiece con https://. Déjalos vacíos si no quieres botón.</p>
      <div class="dos-col">
        <label class="campo"><span class="etiqueta">Empieza</span>
          <input class="entrada" type="datetime-local" name="inicio" value="${esc(aLocal(p.inicio))}"></label>
        <label class="campo"><span class="etiqueta">Termina</span>
          <input class="entrada" type="datetime-local" name="fin" value="${esc(aLocal(p.fin))}"></label>
      </div>
      <p class="nota" style="margin:-8px 0 16px">Sin fecha de fin, se queda hasta que la pauses.</p>
      <div class="tarjeta" style="margin-bottom:16px">
        <div class="opcion"><span class="texto-opcion">Activa<small>Apágala para pausarla sin borrarla.</small></span>${interruptor({ nombre: "activa", marcado: p.activa, etiqueta: "Promoción activa" })}</div>
      </div>
      <section class="seccion">
        <h2 class="titulo-seccion"><i class="fa fa-eye"></i> Vista previa</h2>
        <p class="nota" id="estado-promo" style="margin-bottom:8px"></p>
        <div class="vista-previa"><div class="promos-lista" id="vista-promo"></div></div>
      </section>
      ${id ? `<button type="button" class="btn peligro chico" data-accion="borrar" style="margin-bottom:8px"><i class="fa fa-trash"></i> Borrar promoción</button>` : ""}
      <div class="acciones-form">
        <a class="btn secundario" href="#/promos">Cancelar</a>
        <button class="btn" type="submit">Guardar</button>
      </div>
    </form>`;

  const form = $("#form-promo", ctx.main);
  const validar = (d) => {
    const errores = {};
    if (!d.titulo.trim()) errores.titulo = "Escribe el título.";
    const url = d.boton_url.trim();
    if (d.boton_texto.trim() && !url) errores.boton_url = "Escribe a dónde lleva el botón.";
    if (url && !/^\/[^\s]*$/.test(url) && !/^https:\/\/[^\s]+$/i.test(url)) errores.boton_url = "Debe empezar con / (página del sitio) o con https://";
    // Sin fecha de inicio, la promoción empieza al guardar: el fin tiene que ser después de ahora
    // (si no, la base de datos la rechaza con el CHECK fin > inicio)
    if (d.fin) {
      const fin = Date.parse(deLocal(d.fin));
      if (d.inicio && fin <= Date.parse(deLocal(d.inicio))) errores.fin = "La fecha de fin debe ser después de la de inicio.";
      else if (!d.inicio && fin <= Date.now()) errores.fin = "Sin fecha de inicio, la promoción empieza al guardar: elige un fin posterior a hoy, o pon también el inicio.";
    }
    return errores;
  };
  const borrador = vincularBorrador(form, `promo:${id || "nueva"}`, { validar });
  let fotoPrevia = urlFoto(p.foto);
  const pintarVista = () => {
    const d = leerFormulario(form);
    const datos = { id: "vista", titulo: d.titulo || "Título de la promoción", texto: d.texto, foto: d.foto, boton_texto: d.boton_texto, boton_url: d.boton_url || "#", inicio: "", fin: "" };
    $("#vista-promo", form).innerHTML = htmlPromos([datos], () => `<img src="${esc(fotoPrevia || urlFoto(d.foto))}" alt="">`);
    // En la vista previa el botón no navega
    form.querySelectorAll("#vista-promo a").forEach((a) => { a.removeAttribute("href"); a.setAttribute("aria-disabled", "true"); a.removeAttribute("target"); });
    const e = estadoPromo({ activa: d.activa, inicio: deLocal(d.inicio), fin: deLocal(d.fin) });
    $("#estado-promo", form).innerHTML = `<span class="chip ${e.chip}">${esc(e.texto)}</span>`;
  };
  activarCampoFoto(form, { carpeta: "promos", nombreDe: () => form.titulo.value || "promo", alSubir: (ruta) => { fotoPrevia = ""; form.foto.value = ruta; pintarVista(); } });
  form.addEventListener("input", pintarVista);
  form.addEventListener("change", pintarVista);
  form.addEventListener("borrador-restaurado", () => { fotoPrevia = ""; pintarVista(); });
  pintarVista();

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const d = leerFormulario(form);
    const url = d.boton_url.trim();
    if (!marcarErrores(form, validar(d))) return;
    const fila = {
      titulo: d.titulo.trim(), texto: d.texto.trim(), foto: d.foto || null,
      boton_texto: d.boton_texto.trim() || null, boton_url: d.boton_texto.trim() ? url : null,
      inicio: deLocal(d.inicio) || new Date().toISOString(), fin: deLocal(d.fin), activa: d.activa,
    };
    try {
      await ocupado(form.querySelector("[type=submit]"), () => q(() => (id ? sb.from("promociones").update(fila).eq("id", id) : sb.from("promociones").insert(fila))));
      borrador.limpiar();
      toast("Promoción guardada");
      location.hash = "#/promos";
    } catch (err) { toast(err.message, { error: true }); }
  });

  form.addEventListener("click", async (e) => {
    if (!e.target.closest('[data-accion="borrar"]')) return;
    if (!(await confirmar({ titulo: "¿Borrar esta promoción?", texto: "Si solo quieres quitarla un tiempo, apaga “Activa”. Borrarla no se puede deshacer.", si: "Borrar", peligro: true }))) return;
    try {
      await q(() => sb.from("promociones").delete().eq("id", id));
      borrador.limpiar();
      toast("Promoción borrada");
      location.hash = "#/promos";
    } catch (err) { toast(err.message, { error: true }); }
  });
  return () => borrador.soltar();
}
