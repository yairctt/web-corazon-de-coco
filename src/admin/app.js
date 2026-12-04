// Panel de administración de Corazón de Coco (/admin). App de una sola página con rutas en el "#".
import { sb, esAdmin, correoSesion, alPedirReingreso, mensajeError } from "./lib/sb.js";
import { $, esc, toast, abrirHoja, marcarErrores, confirmar, controlarBoton, ocupado } from "./lib/ui.js";
import { hayCambiosSinGuardar, descartarCambios } from "./lib/borradores.js";
import { retomar as retomarPublicacion } from "./lib/publicar.js";
import * as hoy from "./pantallas/hoy.js";
import * as pedidos from "./pantallas/pedidos.js";
import * as rebanadas from "./pantallas/rebanadas.js";
import * as catalogo from "./pantallas/catalogo.js";
import * as promos from "./pantallas/promos.js";
import * as ajustes from "./pantallas/ajustes.js";
import * as mas from "./pantallas/mas.js";
import * as mantenimiento from "./pantallas/mantenimiento.js";
import * as entrega from "./pantallas/entrega.js";
import * as mensajes from "./pantallas/mensajes.js";
import * as avisos from "./pantallas/avisos.js";

const app = document.getElementById("app");

// ----------------------------------------------------------------------------- Rutas
// [patrón, módulo.función, sección del menú inferior]
const RUTAS = [
  [/^\/?(hoy)?$/, hoy.inicio, "hoy"],
  [/^\/pedidos$/, pedidos.lista, "pedidos"],
  [/^\/pedidos\/calendario$/, pedidos.calendario, "pedidos"],
  [/^\/pedidos\/nuevo$/, pedidos.formulario, "pedidos"],
  [/^\/pedidos\/(?<id>[0-9a-f-]{36})$/, pedidos.formulario, "pedidos"],
  [/^\/fechas$/, pedidos.calendario, "pedidos"],
  [/^\/rebanadas$/, rebanadas.lista, "rebanadas"],
  [/^\/rebanadas\/nueva$/, rebanadas.formulario, "rebanadas"],
  [/^\/rebanadas\/(?<id>[0-9a-f-]{36})$/, rebanadas.formulario, "rebanadas"],
  [/^\/catalogo$/, catalogo.productos, "catalogo"],
  [/^\/catalogo\/categorias$/, catalogo.categorias, "catalogo"],
  [/^\/catalogo\/producto\/nuevo$/, catalogo.formProducto, "catalogo"],
  [/^\/catalogo\/producto\/(?<id>[0-9a-f-]{36})$/, catalogo.formProducto, "catalogo"],
  [/^\/catalogo\/categoria\/nueva$/, catalogo.formCategoria, "catalogo"],
  [/^\/catalogo\/categoria\/(?<id>[0-9a-f-]{36})$/, catalogo.formCategoria, "catalogo"],
  [/^\/mas$/, mas.menu, "mas"],
  [/^\/promos$/, promos.lista, "mas"],
  [/^\/promos\/nueva$/, promos.formulario, "mas"],
  [/^\/promos\/(?<id>[0-9a-f-]{36})$/, promos.formulario, "mas"],
  [/^\/ajustes$/, ajustes.formulario, "mas"],
  [/^\/respaldos$/, mantenimiento.pantalla, "mas"],
  [/^\/zonas$/, entrega.zonas, "mas"],
  [/^\/mensajes$/, mensajes.pantalla, "mas"],
  [/^\/avisos$/, avisos.pantalla, "mas"],
];

const NAV = [
  ["hoy", "#/hoy", "Hoy", '<i class="fa fa-home"></i>'],
  ["pedidos", "#/pedidos", "Pedidos", '<i class="fa fa-calendar"></i>'],
  ["rebanadas", "#/rebanadas", "Rebanadas", '<i class="fa fa-birthday-cake"></i>'],
  ["catalogo", "#/catalogo", "Catálogo", '<i class="fa fa-th-large"></i>'],
  ["mas", "#/mas", "Más", '<i class="fa fa-bars"></i>'],
];

let limpiarPantalla = null;
let navegando = 0;
let hashActual = null; // pantalla que está a la vista (para regresar si la dueña decide no salir)
let preguntando = false;

/** Antes de cambiar de pantalla con cambios sin guardar: "¿Salir sin guardar?". Devuelve true si se puede seguir. */
async function puedeSalir() {
  if (hashActual === null || location.hash === hashActual || !hayCambiosSinGuardar()) return true;
  const destino = location.hash;
  history.replaceState(null, "", hashActual); // mientras decide, se queda en la pantalla actual
  if (preguntando) return false;
  preguntando = true;
  const salir = await confirmar({ titulo: "Tienes cambios sin guardar", texto: "Si sales ahora, se pierden los cambios que hiciste en esta pantalla.", si: "Salir sin guardar", no: "Seguir editando", peligro: true });
  preguntando = false;
  if (!salir) return false;
  descartarCambios();
  history.replaceState(null, "", destino);
  return true;
}

function leerHash() {
  const [ruta, consulta = ""] = location.hash.replace(/^#/, "").split("?");
  return { ruta: ruta || "/hoy", query: Object.fromEntries(new URLSearchParams(consulta)) };
}

function pintarEsqueleto(seccion) {
  if (!$(".nav", app)) {
    app.innerHTML = `
      <header class="cabecera">
        <a class="btn-icono volver" hidden aria-label="Regresar"><i class="fa fa-chevron-left"></i></a>
        <span class="corazon-cabecera" aria-hidden="true"><i class="fa fa-heart"></i></span>
        <h1 id="titulo-pantalla" tabindex="-1"></h1>
        <span id="cabecera-extra"></span>
      </header>
      <main class="contenido" id="contenido"></main>
      <nav class="nav" aria-label="Secciones del panel">
        ${NAV.map(([id, href, texto, icono]) => `<a href="${href}" data-seccion="${id}">${icono}<span>${texto}</span></a>`).join("")}
      </nav>`;
  }
  for (const a of app.querySelectorAll(".nav a")) {
    if (a.dataset.seccion === seccion) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
  pintarInsignia();
}

// ----------------------------------------------------------------------------- Pedidos nuevos (insignia del menú)
let nuevosPendientes = 0;
function pintarInsignia() {
  for (const id of ["hoy", "pedidos"]) {
    const a = app.querySelector(`.nav a[data-seccion="${id}"]`);
    if (!a) continue;
    let b = a.querySelector(".insignia");
    if (!nuevosPendientes) { if (b) b.remove(); a.removeAttribute("aria-description"); continue; }
    if (!b) { b = document.createElement("span"); b.className = "insignia"; b.setAttribute("aria-hidden", "true"); a.appendChild(b); }
    b.textContent = nuevosPendientes > 9 ? "9+" : String(nuevosPendientes);
    a.setAttribute("aria-description", `${nuevosPendientes} pedido${nuevosPendientes === 1 ? "" : "s"} nuevo${nuevosPendientes === 1 ? "" : "s"}`);
  }
}
async function contarNuevos() {
  const { count, error } = await sb.from("pedidos").select("id", { count: "exact", head: true }).eq("estado", "nuevo");
  if (!error) { nuevosPendientes = count || 0; pintarInsignia(); }
}
document.addEventListener("cdc:nuevos", (e) => { nuevosPendientes = e.detail; pintarInsignia(); });

async function navegar() {
  if (!(await puedeSalir())) return;
  hashActual = location.hash;
  const turno = ++navegando;
  const { ruta, query } = leerHash();
  const encontrada = RUTAS.map(([re, fn, seccion]) => ({ m: ruta.match(re), fn, seccion })).find((r) => r.m);
  if (!encontrada) { location.replace("#/hoy"); return; }
  if (limpiarPantalla) { try { limpiarPantalla(); } catch { /* nada */ } limpiarPantalla = null; }
  pintarEsqueleto(encontrada.seccion);
  // Contenedor nuevo en cada pantalla: así no se acumulan los listeners de la anterior
  const viejo = $("#contenido", app);
  const main = viejo.cloneNode(false);
  viejo.replaceWith(main);
  const titulo = $("#titulo-pantalla", app);
  const volver = $(".volver", app);
  const extra = $("#cabecera-extra", app);
  main.innerHTML = "";
  extra.innerHTML = "";
  window.scrollTo(0, 0);
  const ctx = {
    main, query, params: encontrada.m.groups || {},
    titulo(t) { titulo.textContent = t; document.title = `${t} · Panel`; },
    volver(href) { volver.hidden = !href; if (href) volver.setAttribute("href", href); },
    extra(html) { extra.innerHTML = html; return extra; },
    vigente: () => turno === navegando, // false si ya se cambió de pantalla (respuestas que llegan tarde)
  };
  ctx.volver(null);
  try {
    const r = await encontrada.fn(ctx);
    if (turno === navegando && typeof r === "function") limpiarPantalla = r;
  } catch (e) {
    if (turno === navegando) main.innerHTML = `<div class="vacio" role="alert"><i class="fa fa-exclamation-circle"></i><p>${esc(e.message || "Algo salió mal.")}</p></div>`;
  }
  // Para lectores de pantalla: anunciar la pantalla nueva
  if (turno === navegando && document.activeElement && document.activeElement.closest && document.activeElement.closest(".nav")) titulo.focus({ preventScroll: true });
}

// ----------------------------------------------------------------------------- Entrar
function pantallaEntrar(mensaje = "") {
  if (limpiarPantalla) { limpiarPantalla(); limpiarPantalla = null; }
  document.title = "Entrar · Panel Corazón de Coco";
  const correo = localStorage.getItem("cdc-panel-correo") || "";
  app.innerHTML = `
    <main class="entrar">
      <div class="tarjeta">
        <span class="corazon" aria-hidden="true"><i class="fa fa-heart"></i></span>
        <h1 class="marca">Corazón de Coco</h1>
        <p class="subtitulo">Panel de tu negocio</p>
        ${mensaje ? `<div class="aviso ${mensaje.tipo || ""}" role="alert"><span>${esc(mensaje.texto || mensaje)}</span></div>` : ""}
        <form id="form-entrar" novalidate>
          <label class="campo"><span class="etiqueta">Correo</span>
            <input class="entrada" type="email" name="correo" autocomplete="username" inputmode="email" required value="${esc(correo)}"></label>
          <label class="campo"><span class="etiqueta">Contraseña</span>
            <input class="entrada" type="password" name="contrasena" autocomplete="current-password" required></label>
          <button class="btn bloque" type="submit">Entrar</button>
        </form>
        <p style="text-align:center;margin-top:12px"><button type="button" class="btn-texto" id="olvide">¿Olvidaste tu contraseña?</button></p>
      </div>
    </main>`;
  const form = $("#form-entrar", app);
  controlarBoton(form, { validar: (d) => ({ ...(!d.correo.trim() ? { correo: "Escribe tu correo." } : {}), ...(!d.contrasena ? { contrasena: "Escribe tu contraseña." } : {}) }) });
  (correo ? form.contrasena : form.correo).focus();
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const correoV = form.correo.value.trim(), pass = form.contrasena.value;
    if (!marcarErrores(form, { ...(!correoV ? { correo: "Escribe tu correo." } : {}), ...(!pass ? { contrasena: "Escribe tu contraseña." } : {}) })) return;
    const boton = form.querySelector("button[type=submit]");
    const { error } = await ocupado(boton, () => sb.auth.signInWithPassword({ email: correoV, password: pass }));
    if (error) { marcarErrores(form, { contrasena: mensajeError(error) }); return; }
    localStorage.setItem("cdc-panel-correo", correoV);
    await arrancar();
  });
  $("#olvide", app).addEventListener("click", async () => {
    const correoV = form.correo.value.trim();
    if (!correoV) { marcarErrores(form, { correo: "Escribe tu correo y vuelve a tocar “¿Olvidaste tu contraseña?”." }); return; }
    const { error } = await sb.auth.resetPasswordForEmail(correoV, { redirectTo: `${location.origin}/admin/nueva-contrasena` });
    if (error && /rate/i.test(error.message)) { toast(mensajeError(error), { error: true }); return; }
    // Mismo mensaje exista o no la cuenta (no se revela qué correos están registrados)
    toast("Si el correo está registrado, te llegará un enlace para crear una contraseña nueva.", { duracion: 7000 });
  });
}

function pantallaNuevaContrasena() {
  document.title = "Nueva contraseña · Panel Corazón de Coco";
  app.innerHTML = `
    <main class="entrar">
      <div class="tarjeta">
        <span class="corazon" aria-hidden="true"><i class="fa fa-heart"></i></span>
        <h1 class="marca">Nueva contraseña</h1>
        <p class="subtitulo">Escríbela dos veces. Mínimo 8 caracteres.</p>
        <form id="form-nueva" novalidate>
          <label class="campo"><span class="etiqueta">Contraseña nueva</span>
            <input class="entrada" type="password" name="contrasena" autocomplete="new-password" minlength="8" required></label>
          <label class="campo"><span class="etiqueta">Repítela</span>
            <input class="entrada" type="password" name="repetida" autocomplete="new-password" minlength="8" required></label>
          <button class="btn bloque" type="submit">Guardar y entrar</button>
        </form>
      </div>
    </main>`;
  const form = $("#form-nueva", app);
  const validarNueva = (d) => (d.contrasena.length < 8 ? { contrasena: "Debe tener al menos 8 caracteres." } : d.contrasena !== d.repetida ? { repetida: "Las dos contraseñas no coinciden." } : {});
  controlarBoton(form, { validar: validarNueva });
  form.contrasena.focus();
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const a = form.contrasena.value;
    if (!marcarErrores(form, validarNueva({ contrasena: a, repetida: form.repetida.value }))) return;
    const { error } = await ocupado(form.querySelector("[type=submit]"), () => sb.auth.updateUser({ password: a }));
    if (error) { marcarErrores(form, { contrasena: /different from the old|same/i.test(error.message) ? "Usa una contraseña distinta a la anterior." : mensajeError(error) }); return; }
    toast("Listo, tu contraseña quedó guardada.");
    history.replaceState(null, "", "/admin/#/hoy");
    await arrancar();
  });
}

// Sesión vencida a media edición: se pide la contraseña sin salir de la pantalla
alPedirReingreso(async () => {
  const correo = await correoSesion();
  return new Promise((resolver) => {
    const { hoja, cerrar } = abrirHoja(`
      <h2>Vuelve a entrar</h2>
      <p>Tu sesión venció. Lo que escribiste sigue aquí: entra de nuevo y se guarda.</p>
      <form novalidate>
        <label class="campo"><span class="etiqueta">Correo</span>
          <input class="entrada" type="email" name="correo" autocomplete="username" value="${esc(correo)}" required></label>
        <label class="campo"><span class="etiqueta">Contraseña</span>
          <input class="entrada" type="password" name="contrasena" autocomplete="current-password" required autofocus></label>
        <div class="botones">
          <button type="button" class="btn secundario" data-r="no">Cancelar</button>
          <button type="submit" class="btn">Entrar y guardar</button>
        </div>
      </form>`, { etiqueta: "Vuelve a entrar", bloqueante: true, alCerrar: (v) => resolver(v === true) });
    const form = hoja.querySelector("form");
    controlarBoton(form, { validar: (d) => ({ ...(!d.correo.trim() ? { correo: "Escribe tu correo." } : {}), ...(!d.contrasena ? { contrasena: "Escribe tu contraseña." } : {}) }) });
    form.contrasena.focus();
    hoja.querySelector('[data-r="no"]').addEventListener("click", () => cerrar(false));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const { error } = await ocupado(form.querySelector("[type=submit]"), () => sb.auth.signInWithPassword({ email: form.correo.value.trim(), password: form.contrasena.value }));
      if (error) { marcarErrores(form, { contrasena: mensajeError(error) }); return; }
      cerrar(true);
    });
  });
});

// ----------------------------------------------------------------------------- Arranque
let escuchandoRutas = false;
function alCambiarRuta() { navegar(); contarNuevos(); }
async function arrancar() {
  const { data } = await sb.auth.getSession();
  if (!data.session) { pantallaEntrar(); return; }
  if (!(await esAdmin())) {
    await sb.auth.signOut();
    pantallaEntrar({ tipo: "rojo", texto: "Esta cuenta no tiene acceso al panel." });
    return;
  }
  if (!escuchandoRutas) {
    window.addEventListener("hashchange", alCambiarRuta);
    escuchandoRutas = true;
    // La insignia de pedidos nuevos se revisa al volver a la app y cada 2 minutos mientras está a la vista
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && escuchandoRutas) contarNuevos(); });
    setInterval(() => { if (document.visibilityState === "visible" && escuchandoRutas) contarNuevos(); }, 120000);
  }
  retomarPublicacion();
  // Service worker del panel (avisos push y abrir el pedido al tocar la notificación)
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/admin/sw.js", { scope: "/admin/" }).catch(() => {});
  await navegar();
  contarNuevos();
}

export async function salir() {
  // Primero se deja de escuchar las rutas: si no, el cambio de "#" volvería a pintar el panel
  window.removeEventListener("hashchange", alCambiarRuta);
  escuchandoRutas = false;
  navegando++;
  hashActual = null;
  await sb.auth.signOut();
  history.replaceState(null, "", "/admin/");
  pantallaEntrar({ tipo: "verde", texto: "Saliste del panel." });
}
window.addEventListener("cdc:salir", salir);

async function iniciar() {
  if (/\/nueva-contrasena\/?$/.test(location.pathname)) {
    // El enlace del correo trae la sesión de recuperación en la URL; supabase-js la lee sola
    let listo = false;
    sb.auth.onAuthStateChange((evento) => { if (evento === "PASSWORD_RECOVERY" && !listo) { listo = true; pantallaNuevaContrasena(); } });
    const { data } = await sb.auth.getSession();
    if (data.session && !listo) { listo = true; pantallaNuevaContrasena(); }
    setTimeout(() => {
      if (!listo) pantallaEntrar({ tipo: "ambar", texto: "El enlace ya se usó o venció. Pide uno nuevo con “¿Olvidaste tu contraseña?”." });
    }, 2500);
    return;
  }
  // Si la sesión vence, no se cambia de pantalla (se perdería lo escrito): la siguiente consulta
  // pide la contraseña en una capa encima (ver alPedirReingreso) y reintenta.
  await arrancar();
}

iniciar();
