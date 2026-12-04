// Mensajes de WhatsApp por estado del pedido y datos para el anticipo (privados: solo los ve la dueña).
import { sb, q } from "../lib/sb.js";
import { $, $$, esc, toast, ocupado, esqueletos, errorConReintento } from "../lib/ui.js";
import { vincularBorrador } from "../lib/borradores.js";
import { PLANTILLAS_BASE, NOMBRES_PLANTILLAS, VARIABLES, olvidarConfig } from "../lib/flujo.js";

export async function pantalla(ctx) {
  ctx.titulo("Mensajes y pagos");
  ctx.volver("#/ajustes");
  ctx.main.innerHTML = esqueletos(5);
  let priv;
  try { priv = (await q(() => sb.from("ajustes_privados").select("datos_anticipo, plantillas_whatsapp").eq("id", 1)))[0] || {}; }
  catch (e) { errorConReintento(ctx.main, e, () => pantalla(ctx)); return; }
  if (!ctx.vigente()) return;
  const guardadas = priv.plantillas_whatsapp || {};

  ctx.main.innerHTML = `
    <form id="form-mensajes" novalidate>
      <section class="tarjeta seccion">
        <h2 class="titulo-seccion"><i class="fa fa-university"></i> Datos para el anticipo</h2>
        <label class="campo"><span class="sr-only">Datos para el pago</span>
          <textarea class="entrada" name="datos_anticipo" rows="4" maxlength="600" placeholder="Banco, número de cuenta o CLABE, a nombre de…">${esc(priv.datos_anticipo || "")}</textarea>
          <span class="ayuda">Solo se comparten por WhatsApp cuando aceptas un pastel. No aparecen en el sitio.</span></label>
      </section>
      <section class="seccion">
        <h2 class="titulo-seccion"><i class="fa fa-whatsapp"></i> Mensajes para tus clientes</h2>
        <p class="nota" style="margin-bottom:12px">Se llenan solos con los datos del pedido. Siempre puedes cambiarlos antes de enviar.</p>
        ${Object.keys(PLANTILLAS_BASE).map((k) => `
          <label class="campo tarjeta"><span class="etiqueta">${esc(NOMBRES_PLANTILLAS[k])}</span>
            <textarea class="entrada" name="p_${k}" rows="5" maxlength="1500">${esc(guardadas[k] || PLANTILLAS_BASE[k])}</textarea>
            <button type="button" class="btn-texto" data-restaurar="${k}">Restaurar el texto original</button></label>`).join("")}
        <details class="avanzado"><summary>¿Qué significa {nombre}, {folio}…?</summary>
          <ul class="nota">${Object.entries(VARIABLES).map(([v, t]) => `<li><strong>${esc(v)}</strong>: ${esc(t)}</li>`).join("")}</ul>
        </details>
      </section>
      <div class="acciones-form"><button class="btn bloque" type="submit">Guardar</button></div>
    </form>`;
  const form = $("#form-mensajes", ctx.main);
  const borrador = vincularBorrador(form, "mensajes");
  form.addEventListener("click", (e) => {
    const b = e.target.closest("[data-restaurar]");
    if (!b) return;
    form[`p_${b.dataset.restaurar}`].value = PLANTILLAS_BASE[b.dataset.restaurar];
    borrador.marcar();
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    // Solo se guardan los mensajes que cambiaron (los demás siguen el texto original)
    const plantillas = {};
    for (const k of Object.keys(PLANTILLAS_BASE)) {
      const v = form[`p_${k}`].value.trim();
      if (v && v !== PLANTILLAS_BASE[k]) plantillas[k] = v;
    }
    try {
      await ocupado(form.querySelector("[type=submit]"), () => q(() => sb.from("ajustes_privados")
        .update({ datos_anticipo: form.datos_anticipo.value.trim() || null, plantillas_whatsapp: plantillas }).eq("id", 1)));
      olvidarConfig();
      borrador.limpiar();
      toast("Mensajes guardados");
    } catch (err) { toast(err.message, { error: true }); }
  });
  $$("textarea", form).forEach((t) => t.setAttribute("spellcheck", "true"));
  return () => borrador.soltar();
}
