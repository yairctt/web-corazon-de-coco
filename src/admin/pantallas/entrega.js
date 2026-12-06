// Zonas de entrega a domicilio: colonias con su costo de envío. En el sitio solo aparecen las activas;
// el cliente también puede elegir "Mi colonia no está" (envío por cotizar).
import { sb, q } from "../lib/sb.js";
import { LIMITES, validarNombreZona } from "../../js/comun/validacion.mjs";
import { $, esc, dinero, toast, confirmar, abrirHoja, ocupado, esqueletos, errorConReintento, marcarErrores, interruptor, controlarBoton } from "../lib/ui.js";

export async function zonas(ctx) {
  ctx.titulo("Zonas de entrega");
  ctx.volver("#/ajustes");
  ctx.main.innerHTML = `
    <p class="subtitulo">Colonias a las que llevas pedidos y cuánto cobras de envío. En el sitio solo aparecen las activas, más la opción “Mi colonia no está”.</p>
    <div id="aviso-domicilio"></div>
    <div id="lista-zonas">${esqueletos(4)}</div>
    <button type="button" class="btn rosa flotante" data-accion="nueva"><i class="fa fa-plus"></i> Agregar colonia</button>`;
  const caja = $("#lista-zonas", ctx.main);
  let filas = [];
  const cargar = async () => {
    try {
      const [zs, aj] = await Promise.all([
        q(() => sb.from("zonas_entrega").select("id, nombre, costo, activa, orden").order("orden").order("nombre")),
        q(() => sb.from("ajustes").select("domicilio_activo").eq("id", 1)).then((r) => r[0] || {}),
      ]);
      if (!ctx.vigente()) return;
      filas = zs;
      $("#aviso-domicilio", ctx.main).innerHTML = aj.domicilio_activo ? "" :
        '<div class="aviso ambar"><i class="fa fa-info-circle"></i><span>La entrega a domicilio está apagada: el sitio solo ofrece “Paso a recogerlo”. Se enciende en <a href="#/ajustes">Ajustes</a>.</span></div>';
      caja.innerHTML = filas.length ? `<ul class="lista">${filas.map((z) => `
        <li class="fila ${z.activa ? "" : "oculta"}">
          <button type="button" class="cuerpo boton-fila" data-editar="${esc(z.id)}">
            <span class="nombre">${esc(z.nombre)}</span>
            <span class="detalle">${Number(z.costo) ? `Envío ${dinero(z.costo)}` : "Envío sin costo"}${z.activa ? "" : " · no aparece en el sitio"}</span>
          </button>
          ${interruptor({ marcado: z.activa, etiqueta: `${z.nombre}: aparece en el sitio`, datos: `data-activa="${esc(z.id)}"` })}
        </li>`).join("")}</ul>` : '<div class="vacio"><i class="fa fa-map-marker"></i><p>Todavía no hay colonias. Agrega las que cubres.</p></div>';
    } catch (e) {
      if (ctx.vigente()) errorConReintento(caja, e, cargar);
    }
  };
  ctx.main.addEventListener("change", async (e) => {
    const t = e.target.closest("[data-activa]");
    if (!t) return;
    try {
      await q(() => sb.from("zonas_entrega").update({ activa: t.checked }).eq("id", t.dataset.activa));
      toast(t.checked ? "Colonia visible en el sitio" : "Colonia oculta en el sitio");
      cargar();
    } catch (err) { t.checked = !t.checked; toast(err.message, { error: true }); }
  });
  ctx.main.addEventListener("click", async (e) => {
    const nueva = e.target.closest('[data-accion="nueva"]');
    const editar = e.target.closest("[data-editar]");
    if (!nueva && !editar) return;
    const z = editar ? filas.find((x) => x.id === editar.dataset.editar) : null;
    if (await hojaZona(z, filas)) cargar();
  });
  await cargar();
}

function hojaZona(z, filas) {
  return new Promise((resolver) => {
    const { hoja, cerrar } = abrirHoja(`
      <h2>${z ? "Editar colonia" : "Nueva colonia"}</h2>
      <form novalidate>
        <label class="campo"><span class="etiqueta">Colonia o zona</span>
          <input class="entrada" name="nombre" maxlength="${LIMITES.colonia.max}" value="${esc(z ? z.nombre : "")}" autofocus></label>
        <label class="campo"><span class="etiqueta">Costo de envío</span>
          <span class="con-prefijo"><span>$</span><input class="entrada" name="costo" type="number" min="0" step="1" inputmode="numeric" value="${esc(z ? z.costo : "")}" placeholder="0"></span>
          <span class="ayuda">0 = envío sin costo.</span></label>
        <div class="botones">
          ${z ? '<button type="button" class="btn peligro" data-r="borrar"><i class="fa fa-trash"></i> Borrar</button>' : '<button type="button" class="btn secundario" data-r="no">Cancelar</button>'}
          <button type="submit" class="btn">Guardar</button>
        </div>
      </form>`, { etiqueta: z ? "Editar colonia" : "Nueva colonia", alCerrar: (v) => resolver(v === true) });
    const form = hoja.querySelector("form");
    const inicial = JSON.stringify([form.nombre.value, form.costo.value]);
    // Mismas reglas que la colonia del pedido (src/js/comun/validacion.mjs y CHECK zonas_entrega_nombre_valido)
    const validar = (d) => {
      const n = validarNombreZona(d.nombre);
      return { ...(n.error ? { nombre: n.error } : {}), ...(!(d.costo === "" || Number(d.costo) >= 0) ? { costo: "Escribe un costo de 0 o más." } : {}) };
    };
    controlarBoton(form, { validar, hayCambios: () => !z || JSON.stringify([form.nombre.value, form.costo.value]) !== inicial });
    form.nombre.focus();
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!marcarErrores(form, validar({ nombre: form.nombre.value, costo: form.costo.value }))) return;
      const nombre = validarNombreZona(form.nombre.value).valor;
      const costo = form.costo.value === "" ? 0 : Number(form.costo.value);
      const fila = { nombre, costo };
      if (!z) fila.orden = ((filas.length ? Math.max(...filas.map((x) => x.orden)) : 0) + 10);
      try {
        await ocupado(form.querySelector("[type=submit]"), () => q(() => (z ? sb.from("zonas_entrega").update(fila).eq("id", z.id) : sb.from("zonas_entrega").insert(fila))));
        toast(z ? "Colonia guardada" : "Colonia agregada");
        cerrar(true);
      } catch (err) { toast(err.message, { error: true }); }
    });
    const no = hoja.querySelector('[data-r="no"]');
    if (no) no.addEventListener("click", () => cerrar(false));
    const borrar = hoja.querySelector('[data-r="borrar"]');
    if (borrar) borrar.addEventListener("click", async () => {
      if (!(await confirmar({ titulo: `¿Borrar “${z.nombre}”?`, texto: "Si solo quieres que no aparezca por un tiempo, apágala. Los pedidos que ya la usaron no cambian.", si: "Borrar", peligro: true }))) return;
      try {
        await q(() => sb.from("zonas_entrega").delete().eq("id", z.id));
        toast("Colonia borrada");
        cerrar(true);
      } catch (err) { toast(err.message, { error: true }); }
    });
  });
}
