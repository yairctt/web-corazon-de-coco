// Rebanadas del día: lista ordenable y formulario con foto. Los cambios se ven al instante en el sitio.
import { sb, q, urlFoto } from "../lib/sb.js";
import { $, esc, dinero, toast, confirmar, ocupado, esqueletos, errorConReintento, leerFormulario, marcarErrores, interruptor } from "../lib/ui.js";
import { vincularBorrador } from "../lib/borradores.js";
import { campoFoto, activarCampoFoto } from "../lib/fotos.js";
import { asa, activarOrden } from "../lib/ordenar.js";

export async function lista(ctx) {
  ctx.titulo("Rebanadas");
  ctx.main.innerHTML = `
    <p class="subtitulo">Los cambios se ven al instante en el sitio, en este mismo orden.</p>
    <div id="lista-rebanadas">${esqueletos(5)}</div>
    <a class="btn rosa flotante" href="#/rebanadas/nueva"><i class="fa fa-plus"></i> Nueva rebanada</a>`;
  const caja = $("#lista-rebanadas", ctx.main);
  let soltarOrden = null;
  const cargar = async () => {
    try {
      const filas = await q(() => sb.from("rebanadas").select("id, nombre, precio, foto, publicada, disponible, etiqueta, orden, stock, nivel").order("orden").order("nombre"));
      if (!ctx.vigente()) return;
      if (!filas.length) {
        caja.innerHTML = `<div class="vacio"><i class="fa fa-birthday-cake"></i><p>Aún no hay rebanadas.</p></div>`;
        return;
      }
      caja.innerHTML = `<ul class="lista" id="orden-rebanadas">${filas.map((r) => `
        <li class="fila ${r.publicada ? "" : "oculta"}" data-id="${esc(r.id)}" data-orden="${esc(r.orden)}">
          ${asa(r.nombre)}
          ${r.foto ? `<img class="foto" src="${esc(urlFoto(r.foto))}" alt="" loading="lazy" width="52" height="52">` : '<span class="foto" aria-hidden="true"></span>'}
          <a class="cuerpo" href="#/rebanadas/${esc(r.id)}" style="text-decoration:none;color:inherit">
            <div class="nombre">${esc(r.nombre)}</div>
            <div class="detalle">${dinero(r.precio)}${r.etiqueta ? ` · ${esc(r.etiqueta)}` : ""}</div>
            <div style="margin-top:4px;display:flex;gap:4px;flex-wrap:wrap">
              ${r.publicada ? "" : '<span class="chip gris">Inactiva</span>'}
              ${!r.disponible ? '<span class="chip gris">Fuera del menú</span>' : r.nivel === "agotado" ? '<span class="chip rojo">Agotada</span>' : r.nivel === "ultimas" ? '<span class="chip ambar">¡Últimas piezas!</span>' : '<span class="chip verde">Disponible</span>'}
              ${r.stock != null ? `<span class="chip gris">${r.stock} pz</span>` : ""}
            </div>
          </a>
          <a class="btn-icono" href="#/rebanadas/${esc(r.id)}" aria-label="Editar ${esc(r.nombre)}"><i class="fa fa-chevron-right"></i></a>
        </li>`).join("")}</ul>`;
      if (soltarOrden) soltarOrden();
      soltarOrden = activarOrden($("#orden-rebanadas", caja), { tabla: "rebanadas" });
    } catch (e) {
      if (ctx.vigente()) errorConReintento(caja, e, cargar);
    }
  };
  await cargar();
  return () => soltarOrden && soltarOrden();
}

export async function formulario(ctx) {
  const id = ctx.params.id;
  ctx.titulo(id ? "Editar rebanada" : "Nueva rebanada");
  ctx.volver("#/rebanadas");
  ctx.main.innerHTML = esqueletos(5);
  let r = { nombre: "", descripcion: "", precio: "", etiqueta: "", resaltada: false, publicada: true, disponible: true, foto: "" };
  if (id) {
    try {
      const filas = await q(() => sb.from("rebanadas").select("*").eq("id", id));
      if (!filas.length) { ctx.main.innerHTML = '<div class="vacio"><p>Esta rebanada ya no existe.</p></div>'; return; }
      r = filas[0];
    } catch (e) { errorConReintento(ctx.main, e, () => formulario(ctx)); return; }
  }
  if (!ctx.vigente()) return;

  ctx.main.innerHTML = `
    <form id="form-rebanada" novalidate>
      ${campoFoto({ ruta: r.foto || "", url: urlFoto(r.foto) })}
      <label class="campo"><span class="etiqueta">Nombre *</span>
        <input class="entrada" name="nombre" required maxlength="80" value="${esc(r.nombre)}"></label>
      <label class="campo"><span class="etiqueta">Descripción</span>
        <textarea class="entrada" name="descripcion" maxlength="200" style="min-height:72px">${esc(r.descripcion)}</textarea></label>
      <div class="dos-col">
        <label class="campo"><span class="etiqueta">Precio *</span>
          <span class="con-prefijo"><span>$</span><input class="entrada" name="precio" type="number" inputmode="decimal" min="0" step="0.5" required value="${esc(r.precio)}"></span></label>
        <label class="campo"><span class="etiqueta">Etiqueta</span>
          <input class="entrada" name="etiqueta" maxlength="24" placeholder="Del día" value="${esc(r.etiqueta || "")}"></label>
      </div>
      <label class="campo"><span class="etiqueta">Piezas de hoy (opcional)</span>
        <input class="entrada" name="stock" type="number" min="0" max="999" step="1" inputmode="numeric" placeholder="Sin contar" value="${esc(r.stock ?? "")}">
        <span class="ayuda">Si las cuentas, los pedidos de la web las descuentan y el sitio avisa “¡Últimas piezas!” (2 o menos) y “Agotado”. Vacío = no se cuentan.</span></label>
      <div class="tarjeta" style="margin-bottom:16px">
        <div class="opcion"><span class="texto-opcion">En el menú hoy<small>Apagada, no aparece en el sitio ni se puede pedir. Encendida, el cliente ve “Disponible”, “¡Últimas piezas!” o “Agotado” según las piezas.</small></span>${interruptor({ nombre: "disponible", marcado: r.disponible, etiqueta: "En el menú hoy" })}</div>
        <div class="opcion"><span class="texto-opcion">Rebanada activa<small>Apagada, se guarda pero no sale ni en “Hoy” ni en el sitio (por ejemplo, una de temporada).</small></span>${interruptor({ nombre: "publicada", marcado: r.publicada, etiqueta: "Rebanada activa" })}</div>
        <div class="opcion"><span class="texto-opcion">Resaltar etiqueta<small>La etiqueta se ve en color.</small></span>${interruptor({ nombre: "resaltada", marcado: r.resaltada, etiqueta: "Resaltar etiqueta" })}</div>
      </div>
      ${id ? `<button type="button" class="btn peligro chico" data-accion="borrar" style="margin-bottom:8px"><i class="fa fa-trash"></i> Borrar rebanada</button>` : ""}
      <div class="acciones-form">
        <a class="btn secundario" href="#/rebanadas">Cancelar</a>
        <button class="btn" type="submit">Guardar</button>
      </div>
    </form>`;

  const form = $("#form-rebanada", ctx.main);
  const validar = (d) => {
    const errores = {};
    if (!d.nombre.trim()) errores.nombre = "Escribe el nombre.";
    if (d.precio === "" || Number(d.precio) < 0) errores.precio = "Escribe el precio.";
    const stock = d.stock === "" ? null : Number(d.stock);
    if (stock !== null && (!Number.isInteger(stock) || stock < 0 || stock > 999)) errores.stock = "Un número de 0 a 999, o vacío.";
    if (!d.foto) errores.foto = "Agrega una foto: en el sitio solo se muestran las rebanadas con foto.";
    return errores;
  };
  const borrador = vincularBorrador(form, `rebanada:${id || "nueva"}`, { validar });
  activarCampoFoto(form, { carpeta: "rebanadas", nombreDe: () => form.nombre.value || "rebanada" });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const d = leerFormulario(form);
    const errores = validar(d);
    const stock = d.stock === "" ? null : Number(d.stock);
    if (errores.foto) toast(errores.foto, { error: true });
    if (!marcarErrores(form, errores)) return;
    const fila = {
      nombre: d.nombre.trim(), descripcion: d.descripcion.trim(), precio: Number(d.precio), etiqueta: d.etiqueta.trim() || null,
      publicada: d.publicada, disponible: d.disponible, resaltada: d.resaltada, foto: d.foto,
    };
    try {
      await ocupado(form.querySelector("[type=submit]"), async () => {
        if (!id) {
          // Las nuevas van al final de la lista
          const ultimas = await q(() => sb.from("rebanadas").select("orden").order("orden", { ascending: false }).limit(1));
          fila.orden = ((ultimas[0] && ultimas[0].orden) || 0) + 10;
        }
        const [guardada] = await q(() => (id ? sb.from("rebanadas").update(fila).eq("id", id).select("id") : sb.from("rebanadas").insert(fila).select("id")));
        // El inventario se cambia con su función (queda registrado en el historial de movimientos)
        if (stock !== (r.stock ?? null)) await q(() => sb.rpc("fijar_stock", { p_rebanada: guardada.id, p_cantidad: stock }));
      });
      borrador.limpiar();
      toast(!fila.publicada ? "Guardado (inactiva, no sale en el sitio)." : fila.disponible ? "Guardado. Ya se ve en el sitio." : "Guardado (fuera del menú de hoy, no sale en el sitio).");
      location.hash = "#/rebanadas";
    } catch (err) { toast(err.message, { error: true }); }
  });

  form.addEventListener("click", async (e) => {
    if (!e.target.closest('[data-accion="borrar"]')) return;
    const si = await confirmar({
      titulo: `¿Borrar “${r.nombre}”?`,
      texto: "Si solo no la vas a hacer por un tiempo, mejor apaga “Rebanada activa”. Borrarla no se puede deshacer.",
      si: "Borrar", peligro: true,
    });
    if (!si) return;
    try {
      await q(() => sb.from("rebanadas").delete().eq("id", id));
      borrador.limpiar();
      toast("Rebanada borrada");
      location.hash = "#/rebanadas";
    } catch (err) { toast(err.message, { error: true }); }
  });
  return () => borrador.soltar();
}
