// Ajustes del negocio (una sola fila). Todo se ve al instante en el sitio, sin publicar.
import { sb, q } from "../lib/sb.js";
import { $, $$, esc, toast, abrirHoja, ocupado, esqueletos, errorConReintento, leerFormulario, marcarErrores, interruptor, controlarBoton } from "../lib/ui.js";
import { vincularBorrador } from "../lib/borradores.js";
import { textoTopbar } from "../../js/comun/sitio.mjs";
import { hoyMx } from "../../js/comun/fechas.mjs";
import { numeroGuardado } from "../../js/comun/whatsapp.cjs";

const DIAS = [["lunes", "Lunes"], ["martes", "Martes"], ["miercoles", "Miércoles"], ["jueves", "Jueves"], ["viernes", "Viernes"], ["sabado", "Sábado"], ["domingo", "Domingo"]];
const METODOS = ["Efectivo", "Transferencia", "Tarjeta", "Depósito en OXXO"];

/** Hoja rápida para cerrar temporalmente o volver a abrir. Devuelve los ajustes nuevos o null. */
export function hojaCerrar(ajustes) {
  return new Promise((resolver) => {
    const cerrado = ajustes && ajustes.cerrado;
    const { hoja, cerrar } = abrirHoja(cerrado ? `
      <h2>¿Volver a abrir?</h2>
      <p>El sitio dejará de mostrar el aviso de cierre y el cotizador aceptará fechas otra vez.</p>
      <div class="botones">
        <button type="button" class="btn secundario" data-r="no">Cancelar</button>
        <button type="button" class="btn verde" data-r="abrir" autofocus>Volver a abrir</button>
      </div>` : `
      <h2>Cerrar temporalmente</h2>
      <p>El sitio mostrará tu mensaje en la barra de arriba y el cotizador no dejará elegir fechas hasta tu regreso.</p>
      <form novalidate>
        <label class="campo"><span class="etiqueta">Mensaje</span>
          <input class="entrada" name="cerrado_mensaje" maxlength="120" value="${esc((ajustes && ajustes.cerrado_mensaje) || "Estamos de vacaciones")}" autofocus></label>
        <label class="campo"><span class="etiqueta">¿Cuándo regresas? (opcional)</span>
          <input class="entrada" type="date" name="cerrado_hasta" min="${hoyMx()}" value="${esc((ajustes && ajustes.cerrado_hasta) || "")}">
          <span class="ayuda">Si la dejas vacía, el cierre sigue hasta que vuelvas a abrir.</span></label>
        <div class="botones">
          <button type="button" class="btn secundario" data-r="no">Cancelar</button>
          <button type="submit" class="btn">Cerrar</button>
        </div>
      </form>`, { etiqueta: cerrado ? "Volver a abrir" : "Cerrar temporalmente", alCerrar: (v) => resolver(v || null) });
    const guardar = async (cambios, boton) => {
      try {
        const [nuevos] = await ocupado(boton, () => q(() => sb.from("ajustes").update(cambios).eq("id", 1).select()));
        toast(cambios.cerrado ? "Listo: el sitio ya avisa que estás cerrada." : "Listo: ya estás abierta de nuevo.");
        cerrar(nuevos);
      } catch (e) { toast(e.message, { error: true }); }
    };
    hoja.addEventListener("click", (e) => {
      const b = e.target.closest("[data-r]");
      if (!b) return;
      if (b.dataset.r === "no") cerrar(null);
      if (b.dataset.r === "abrir") guardar({ cerrado: false, cerrado_hasta: null }, b);
    });
    const form = hoja.querySelector("form");
    if (form) {
      controlarBoton(form);
      form.cerrado_mensaje.focus();
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        guardar({ cerrado: true, cerrado_mensaje: form.cerrado_mensaje.value.trim() || null, cerrado_hasta: form.cerrado_hasta.value || null }, form.querySelector("[type=submit]"));
      });
    }
  });
}

const filaPrecio = (tam = "", precio = "") => `
  <div class="dos-col fila-precio" style="grid-template-columns:1fr 1fr 44px;align-items:end">
    <label class="campo"><span class="etiqueta">Tamaño</span><input class="entrada" data-precio="tam" value="${esc(tam)}" placeholder="Ej. Chico (10 personas)" data-sin-borrador></label>
    <label class="campo"><span class="etiqueta">Desde</span><span class="con-prefijo"><span>$</span><input class="entrada" data-precio="valor" type="number" min="0" step="1" inputmode="numeric" value="${esc(precio)}" data-sin-borrador></span></label>
    <button type="button" class="btn-icono" data-accion="quitar-precio" aria-label="Quitar este tamaño" style="margin-bottom:18px"><i class="fa fa-trash"></i></button>
  </div>`;

export async function formulario(ctx) {
  ctx.titulo("Ajustes");
  ctx.volver("#/mas");
  ctx.main.innerHTML = esqueletos(6);
  let a;
  try { a = (await q(() => sb.from("ajustes").select("*").eq("id", 1)))[0]; } catch (e) { errorConReintento(ctx.main, e, () => formulario(ctx)); return; }
  if (!ctx.vigente()) return;
  const otrosMetodos = (a.metodos_pago || []).filter((m) => !METODOS.includes(m)).join(", ");

  ctx.main.innerHTML = `
    <form id="form-ajustes" novalidate>
      <section class="tarjeta seccion">
        <h2 class="titulo-seccion"><i class="fa fa-bullhorn"></i> Aviso de la barra superior</h2>
        <label class="campo"><span class="sr-only">Aviso</span>
          <input class="entrada" name="aviso_topbar" maxlength="90" value="${esc(a.aviso_topbar)}">
          <span class="ayuda">Se ve arriba en todas las páginas del sitio.</span></label>
      </section>

      <section class="tarjeta seccion" id="cerrado">
        <h2 class="titulo-seccion"><i class="fa fa-moon-o"></i> Cerrado temporalmente</h2>
        <div class="opcion"><span class="texto-opcion">No estoy tomando pedidos<small>El sitio lo avisa y el cotizador no deja elegir fechas.</small></span>
          ${interruptor({ nombre: "cerrado", marcado: a.cerrado, etiqueta: "Cerrado temporalmente" })}</div>
        <div id="campos-cerrado">
          <label class="campo"><span class="etiqueta">Mensaje</span>
            <input class="entrada" name="cerrado_mensaje" maxlength="120" value="${esc(a.cerrado_mensaje || "")}" placeholder="Estamos de vacaciones"></label>
          <label class="campo"><span class="etiqueta">Regreso (opcional)</span>
            <input class="entrada" type="date" name="cerrado_hasta" value="${esc(a.cerrado_hasta || "")}"></label>
        </div>
        <p class="nota">Así se verá: <strong id="vista-topbar"></strong></p>
      </section>

      <section class="tarjeta seccion">
        <h2 class="titulo-seccion"><i class="fa fa-calendar"></i> Pedidos</h2>
        <div class="dos-col">
          <label class="campo"><span class="etiqueta">Días de anticipación</span>
            <input class="entrada" type="number" name="dias_anticipacion" min="0" max="60" step="1" inputmode="numeric" value="${esc(a.dias_anticipacion)}"></label>
          <label class="campo"><span class="etiqueta">Pedidos por día</span>
            <input class="entrada" type="number" name="capacidad_por_dia" min="1" step="1" inputmode="numeric" value="${esc(a.capacidad_por_dia ?? "")}" placeholder="Sin límite"></label>
        </div>
        <p class="nota">Cuando un día llega al límite, el cotizador ya no deja elegirlo. Vacío = sin límite.</p>
      </section>

      <section class="tarjeta seccion" id="rebanadas-sitio">
        <h2 class="titulo-seccion"><i class="fa fa-birthday-cake"></i> Rebanadas en el sitio</h2>
        <div class="opcion"><span class="texto-opcion">Ocultar rebanadas agotadas<small>Apagada, las que llegan a 0 piezas salen como “Agotado”. Encendida, desaparecen del sitio hasta que vuelvas a sumar piezas.</small></span>
          ${interruptor({ nombre: "ocultar_rebanadas_agotadas", marcado: a.ocultar_rebanadas_agotadas, etiqueta: "Ocultar rebanadas agotadas" })}</div>
        <p class="nota">Las que apagas en “Hoy” (fuera del menú) nunca salen en el sitio.</p>
      </section>

      <section class="tarjeta seccion" id="pedidos-web">
        <h2 class="titulo-seccion"><i class="fa fa-globe"></i> Pedidos desde la web</h2>
        <div class="opcion"><span class="texto-opcion">Entrega a domicilio<small>Apagada, el sitio solo ofrece “Paso a recogerlo”.</small></span>
          ${interruptor({ nombre: "domicilio_activo", marcado: a.domicilio_activo, etiqueta: "Entrega a domicilio" })}</div>
        <div class="botones" style="margin:6px 0 14px">
          <a class="btn secundario chico" href="#/zonas"><i class="fa fa-map-marker"></i> Zonas de entrega</a>
          <a class="btn secundario chico" href="#/mensajes"><i class="fa fa-whatsapp"></i> Mensajes y pagos</a>
        </div>
        <label class="campo"><span class="etiqueta">Rebanadas para hoy, hasta…</span>
          <select class="entrada" name="rebanadas_limite_minutos">
            ${[[30, "30 minutos antes de cerrar"], [60, "1 hora antes de cerrar"], [90, "1 hora y media antes de cerrar"], [120, "2 horas antes de cerrar"], [180, "3 horas antes de cerrar"], [240, "4 horas antes de cerrar"]]
              .map(([v, t]) => `<option value="${v}" ${a.rebanadas_limite_minutos === v ? "selected" : ""}>${t}</option>`).join("")}
          </select>
          <span class="ayuda">Después de esa hora, el sitio solo deja pedir rebanadas para mañana.</span></label>
        <label class="campo"><span class="etiqueta">Anticipo para pasteles (%)</span>
          <input class="entrada" name="anticipo_porcentaje" type="number" min="0" max="100" step="5" inputmode="numeric" value="${esc(a.anticipo_porcentaje ?? 50)}">
          <span class="ayuda">Porcentaje del total que pides para apartar la fecha.</span></label>
      </section>

      <section class="tarjeta seccion">
        <h2 class="titulo-seccion"><i class="fa fa-clock-o"></i> Horario</h2>
        ${DIAS.map(([k, t]) => {
          const h = a.horario && a.horario[k];
          return `<div class="opcion" style="flex-wrap:wrap">
            <span class="texto-opcion"><strong>${t}</strong></span>
            ${interruptor({ nombre: `abierto_${k}`, marcado: !!h, etiqueta: `Abierto el ${t.toLowerCase()}` })}
            <div class="dos-col horas" data-dia="${k}" style="width:100%;margin-top:8px" ${h ? "" : "hidden"}>
              <label class="campo" style="margin:0"><span class="etiqueta">Abre</span><input class="entrada" type="time" name="abre_${k}" value="${esc((h && h.abre) || "08:00")}"></label>
              <label class="campo" style="margin:0"><span class="etiqueta">Cierra</span><input class="entrada" type="time" name="cierra_${k}" value="${esc((h && h.cierra) || "20:00")}"></label>
            </div>
          </div>`;
        }).join("")}
        <p class="nota" style="margin-top:8px">Los días cerrados no aparecen en la página de contacto.</p>
      </section>

      <section class="tarjeta seccion">
        <h2 class="titulo-seccion"><i class="fa fa-truck"></i> Entrega y pagos</h2>
        <label class="campo"><span class="etiqueta">Zona de entrega a domicilio</span>
          <textarea class="entrada" name="zona_entrega" maxlength="300" placeholder="Ej. Cosamaloapan centro; otras colonias con costo extra">${esc(a.zona_entrega || "")}</textarea></label>
        <fieldset class="campo casillas" style="border:0;padding:0">
          <legend class="etiqueta">Métodos de pago</legend>
          ${METODOS.map((m) => `<label><input type="checkbox" name="metodos_pago" data-lista value="${esc(m)}" ${(a.metodos_pago || []).includes(m) ? "checked" : ""}> ${esc(m)}</label>`).join("")}
        </fieldset>
        <label class="campo"><span class="etiqueta">Otros métodos (separados por coma)</span>
          <input class="entrada" name="otros_metodos" value="${esc(otrosMetodos)}"></label>
      </section>

      <section class="tarjeta seccion">
        <h2 class="titulo-seccion"><i class="fa fa-tag"></i> Precios “desde”</h2>
        <p class="nota" style="margin-bottom:12px">Precio de referencia por tamaño de pastel.</p>
        <div id="precios">${Object.entries(a.precios_desde || {}).map(([t, p]) => filaPrecio(t, p)).join("")}</div>
        <button type="button" class="btn secundario chico" data-accion="agregar-precio"><i class="fa fa-plus"></i> Agregar tamaño</button>
        <input type="hidden" name="precios_json" value="">
      </section>

      <section class="tarjeta seccion">
        <h2 class="titulo-seccion"><i class="fa fa-whatsapp"></i> WhatsApp del negocio</h2>
        <label class="campo"><span class="sr-only">Número de WhatsApp</span>
          <input class="entrada" name="whatsapp" type="tel" inputmode="numeric" value="${esc(a.whatsapp)}">
          <span class="ayuda">Tus 10 dígitos (se guarda con 52 de México). Todos los botones de WhatsApp del sitio y de los correos usan este número.</span></label>
      </section>

      <section class="tarjeta seccion">
        <h2 class="titulo-seccion"><i class="fa fa-download"></i> Respaldo</h2>
        <p class="nota" style="margin-bottom:10px">Descarga una copia de todo o baja los respaldos automáticos de cada lunes.</p>
        <a class="btn secundario chico" href="#/respaldos"><i class="fa fa-download"></i> Descargar respaldo</a>
      </section>

      <div class="acciones-form">
        <button class="btn bloque" type="submit">Guardar ajustes</button>
      </div>
    </form>`;

  const form = $("#form-ajustes", ctx.main);
  const preciosCaja = $("#precios", form);
  // Los precios por tamaño se guardan en un campo oculto para que el borrador los recuerde
  const sincronizarPrecios = () => {
    const filas = $$(".fila-precio", preciosCaja).map((f) => [f.querySelector('[data-precio="tam"]').value.trim(), f.querySelector('[data-precio="valor"]').value]);
    form.precios_json.value = JSON.stringify(filas);
  };
  sincronizarPrecios();
  // Reglas de los campos (también deciden si "Guardar ajustes" está activo)
  const validar = (d) => {
    const errores = {};
    const dias = Number(d.dias_anticipacion);
    if (!Number.isInteger(dias) || dias < 0 || dias > 60) errores.dias_anticipacion = "Entre 0 y 60 días.";
    if (d.capacidad_por_dia !== "" && !(Number.isInteger(Number(d.capacidad_por_dia)) && Number(d.capacidad_por_dia) > 0)) errores.capacidad_por_dia = "Un número mayor que 0, o vacío.";
    if (!/^[0-9]{10,15}$/.test(String(d.whatsapp || "").replace(/\D/g, ""))) errores.whatsapp = "Revisa el número: 10 dígitos (o con lada de país).";
    for (const [k, t] of DIAS) {
      if (d[`abierto_${k}`] && (!d[`abre_${k}`] || !d[`cierra_${k}`] || d[`abre_${k}`] >= d[`cierra_${k}`])) errores[`cierra_${k}`] = `${t}: la hora de cierre debe ser después de la de apertura.`;
    }
    let filas = [];
    try { filas = JSON.parse(d.precios_json || "[]"); } catch { /* nada */ }
    for (const [tam, valor] of filas) {
      if (!tam && valor === "") continue;
      if (!tam || valor === "" || Number(valor) < 0) { errores.precios_json = "Cada tamaño necesita nombre y precio."; break; }
    }
    const porcentaje = Number(d.anticipo_porcentaje);
    if (!Number.isInteger(porcentaje) || porcentaje < 0 || porcentaje > 100) errores.anticipo_porcentaje = "Un porcentaje de 0 a 100.";
    return errores;
  };
  const borrador = vincularBorrador(form, "ajustes", { validar });
  if (form.precios_json.value) {
    try {
      const filas = JSON.parse(form.precios_json.value);
      preciosCaja.innerHTML = filas.map(([t, p]) => filaPrecio(t, p)).join("");
    } catch { /* nada */ }
  }
  const actualizar = () => {
    const d = leerFormulario(form);
    $("#campos-cerrado", form).hidden = !d.cerrado;
    for (const [k] of DIAS) $(`.horas[data-dia="${k}"]`, form).hidden = !d[`abierto_${k}`];
    $("#vista-topbar", form).textContent = textoTopbar({ ...d, cerrado_hasta: d.cerrado_hasta || null }) || "(sin aviso)";
  };
  form.addEventListener("input", (e) => { if (e.target.dataset.precio) { sincronizarPrecios(); borrador.marcar(); } actualizar(); });
  form.addEventListener("change", actualizar);
  actualizar();
  form.addEventListener("click", (e) => {
    if (e.target.closest('[data-accion="agregar-precio"]')) {
      preciosCaja.insertAdjacentHTML("beforeend", filaPrecio());
      preciosCaja.lastElementChild.querySelector("input").focus();
      sincronizarPrecios(); borrador.marcar();
    }
    const quitar = e.target.closest('[data-accion="quitar-precio"]');
    if (quitar) { quitar.closest(".fila-precio").remove(); sincronizarPrecios(); borrador.marcar(); }
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    sincronizarPrecios();
    const d = leerFormulario(form);
    const errores = validar(d);
    if (errores.precios_json) toast(errores.precios_json, { error: true });
    if (!marcarErrores(form, errores)) return;
    const dias = Number(d.dias_anticipacion);
    const wa = numeroGuardado(d.whatsapp); // 10 dígitos -> 52 + número
    const horario = {};
    for (const [k] of DIAS) horario[k] = d[`abierto_${k}`] ? { abre: d[`abre_${k}`], cierra: d[`cierra_${k}`] } : null;
    const precios = {};
    for (const [tam, valor] of JSON.parse(d.precios_json || "[]")) if (tam) precios[tam] = Number(valor);
    const porcentaje = Number(d.anticipo_porcentaje);
    const metodos = [...(d.metodos_pago || []), ...d.otros_metodos.split(",").map((m) => m.trim()).filter(Boolean)];
    const fila = {
      aviso_topbar: d.aviso_topbar.trim(),
      cerrado: d.cerrado, cerrado_mensaje: d.cerrado_mensaje.trim() || null, cerrado_hasta: d.cerrado_hasta || null,
      dias_anticipacion: dias, capacidad_por_dia: d.capacidad_por_dia === "" ? null : Number(d.capacidad_por_dia),
      horario, zona_entrega: d.zona_entrega.trim() || null,
      ocultar_rebanadas_agotadas: d.ocultar_rebanadas_agotadas,
      domicilio_activo: d.domicilio_activo, rebanadas_limite_minutos: Number(d.rebanadas_limite_minutos), anticipo_porcentaje: porcentaje, metodos_pago: [...new Set(metodos)], precios_desde: precios, whatsapp: wa,
    };
    try {
      await ocupado(form.querySelector("[type=submit]"), () => q(() => sb.from("ajustes").update(fila).eq("id", 1)));
      borrador.limpiar();
      toast("Ajustes guardados. Ya se ven en el sitio.");
    } catch (err) { toast(err.message, { error: true }); }
  });
  return () => borrador.soltar();
}
