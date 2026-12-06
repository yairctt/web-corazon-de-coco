// Reglas de los campos que llena el cliente. Las usan el sitio (pedido.js, builder.js, antojos.js), el panel
// (alta y edición de pedidos) y /api/pedido. Así el navegador y el servidor aceptan y rechazan exactamente lo mismo.
// La base de datos repite estas reglas (migración 20261206000100_validacion_campos.sql): funciones *_valido()
// en los CHECK de pedidos y en crear_pedido_web(). Si cambias una regla aquí, cámbiala allá también.
//
// Cada validador devuelve { valor, error }: `valor` ya limpio (lo que se guarda) y `error` = mensaje en español o null.

export const LIMITES = {
  nombre: { min: 2, max: 60 },
  direccion: { min: 5, max: 200 },
  colonia: { min: 2, max: 60 },
  dedicatoria: 40,
  cambios: 500,
  notas: 300,
  notasPanel: 1000,  // notas internas del pedido (panel), varias líneas
  cantidad: 20,      // por rebanada (o lo que haya en inventario, si es menos)
  telefonoEscrito: 22, // "+52 1 (288) 123 45 67"
  correo: 254,
};

// Letras del español (y del latín con acentos): A-Z, a-z y los rangos U+00C0-00D6, U+00D8-00F6 y U+00F8-00FF
// (incluyen ñ, ü, á…; no incluyen × ni ÷).
const LETRA = "A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u00FF";
const RE_NOMBRE = new RegExp(`^[${LETRA} .'\u2019-]+$`);
const RE_COLONIA = new RegExp(`^[${LETRA}0-9 .,'\u2019#/-]+$`);
const RE_DEDICATORIA = new RegExp(`^[${LETRA}0-9 .,;:!¡?¿'\u2019"\u201C\u201D()&#/+%-]*$`);
const RE_LETRA = new RegExp(`[${LETRA}]`, "g");
const RE_TEL_ESCRITO = /^[\d\s()+.-]*$/;
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Caracteres de control (salvo los que se convierten en espacio), invisibles y de dirección de texto
// eslint-disable-next-line no-control-regex
const RE_CONTROL = /[\u0000-\u001F\u007F-\u009F\u200B\u2028\u2029\u202A-\u202E\u2060-\u2069\uFEFF]/g;

/**
 * Limpia un texto escrito por el cliente: quita etiquetas HTML y caracteres de control, colapsa espacios y recorta.
 * Con { lineas: true } conserva los saltos de línea (máximo uno en blanco seguido): solo para notas del panel.
 */
export function limpiarTexto(v, { lineas = false } = {}) {
  if (typeof v !== "string") return "";
  let t = v.normalize("NFC").replace(/<[^>]*>/g, " ");
  if (lineas) {
    return t.replace(/\r\n?/g, "\n").split("\n")
      .map((l) => l.replace(RE_CONTROL, " ").replace(/\s+/g, " ").trim())
      .join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  return t.replace(RE_CONTROL, " ").replace(/\s+/g, " ").trim();
}

const r = (valor, error = null) => ({ valor, error });
const letras = (t) => (t.match(RE_LETRA) || []).length;

/** Nombre: 2–60, solo letras (con acentos y ñ), espacios, punto, guion y apóstrofo; al menos 2 letras. */
export function validarNombre(v, { quien = "tu" } = {}) {
  const t = limpiarTexto(v);
  const de = quien === "tu" ? "tu nombre" : "el nombre";
  if (!t) return r(t, quien === "tu" ? "Escribe tu nombre." : "Escribe el nombre del cliente.");
  if (t.length > LIMITES.nombre.max) return r(t, `Escribe ${de} con máximo ${LIMITES.nombre.max} caracteres.`);
  if (!RE_NOMBRE.test(t)) return r(t, `Usa solo letras, espacios, punto, guion o apóstrofo en ${de}.`);
  if (letras(t) < LIMITES.nombre.min) return r(t, `Escribe ${de} con al menos ${LIMITES.nombre.min} letras.`);
  return r(t);
}

/**
 * WhatsApp de México: se aceptan espacios, guiones, paréntesis y +52 (o +52 1) al escribir;
 * se guarda con 10 dígitos. Sin letras.
 */
export function validarTelefono(v, { opcional = false } = {}) {
  const t = typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
  if (!t) return r("", opcional ? null : "Escribe tu número de WhatsApp.");
  if (!RE_TEL_ESCRITO.test(t) || t.length > 25) return r(t, "Escribe solo números en el WhatsApp (10 dígitos).");
  let d = t.replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("52")) d = d.slice(2);
  else if (d.length === 13 && d.startsWith("521")) d = d.slice(3);
  if (!/^\d{10}$/.test(d)) return r(t, "Revisa el número de WhatsApp: deben ser 10 dígitos.");
  if (!/^[2-9]/.test(d)) return r(t, "Revisa el número de WhatsApp: no parece un número de México.");
  return r(d);
}

// Correo: parte local con letras, números y . _ % + - (sin puntos al inicio, al final ni seguidos), @,
// dominio con etiquetas de letras, números y guiones, y terminación de 2 a 24 letras. Todo en minúsculas.
// Mismo patrón que correo_valido() en SQL (migración 20261207000100_correos_cliente.sql).
const RE_CORREO = /^[a-z0-9_%+-]+(?:\.[a-z0-9_%+-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

/** Correo (opcional en el pedido): sin espacios, en minúsculas, máximo 254 caracteres (64 antes de la @). */
export function validarCorreo(v, { opcional = true } = {}) {
  const t = typeof v === "string" ? limpiarTexto(v).toLowerCase() : "";
  if (!t) return r("", opcional ? null : "Escribe tu correo.");
  if (t.length > LIMITES.correo) return r(t, `Escribe un correo de máximo ${LIMITES.correo} caracteres.`);
  if (!RE_CORREO.test(t) || t.indexOf("@") > 64) return r(t, "Revisa el correo: debe verse como nombre@ejemplo.com, sin espacios.");
  return r(t);
}

/** Lo que se puede teclear en el campo de WhatsApp (el resto se descarta al escribir). */
export const filtrarTelefono = (v) => String(v || "").replace(/[^\d\s()+.-]/g, "").slice(0, LIMITES.telefonoEscrito);

/** Cantidad de una rebanada: entero de 1 a 20 (o hasta lo que haya en inventario). */
export function validarCantidad(v, { maximo = LIMITES.cantidad } = {}) {
  const max = Math.max(0, Math.min(LIMITES.cantidad, Number.isInteger(maximo) ? maximo : LIMITES.cantidad));
  if (!Number.isInteger(v) || v < 1) return r(v, "La cantidad debe ser un número entero desde 1.");
  if (v > max) return r(v, max ? `Puedes pedir hasta ${max} de cada rebanada.` : "Ya no nos quedan piezas de esta rebanada.");
  return r(v);
}

/** Fecha AAAA-MM-DD que exista en el calendario (la disponibilidad la revisa el servidor). */
export function validarFecha(v) {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return r(v, "Elige la fecha de tu pedido.");
  const [a, m, d] = v.split("-").map(Number);
  const f = new Date(Date.UTC(a, m - 1, d));
  if (f.getUTCFullYear() !== a || f.getUTCMonth() !== m - 1 || f.getUTCDate() !== d) return r(v, "Elige la fecha de tu pedido.");
  return r(v);
}

/** Franja "HH:MM-HH:MM" (que esté en el horario de ese día lo revisa el servidor). */
export function validarFranja(v) {
  const m = typeof v === "string" && /^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/.exec(v);
  if (!m || m[1] + m[2] >= m[3] + m[4]) return r(v, "Elige uno de los horarios disponibles.");
  return r(v);
}

export function validarEntrega(v) {
  return v === "recoger" || v === "domicilio" ? r(v) : r(v, "Elige cómo quieres recibir tu pedido.");
}

/** Dirección de entrega: 5–200 caracteres. */
export function validarDireccion(v, { opcional = false } = {}) {
  const t = limpiarTexto(v);
  if (!t) return r(t, opcional ? null : "Escribe la dirección de entrega.");
  if (t.length < LIMITES.direccion.min || !/[A-Za-z0-9\u00C0-\u00FF]/.test(t)) return r(t, "Escribe la dirección completa: calle, número y referencias.");
  if (t.length > LIMITES.direccion.max) return r(t, `La dirección puede tener hasta ${LIMITES.direccion.max} caracteres.`);
  return r(t);
}

/** Colonia: una de la lista (id) o "otra" con el nombre escrito (2–60). Devuelve { valor: { zona_id, colonia }, error, campo }. */
export function validarColonia(zona, colonia) {
  if (typeof zona === "string" && RE_UUID.test(zona)) return { valor: { zona_id: zona.toLowerCase(), colonia: undefined }, error: null, campo: null };
  if (zona !== "otra") return { valor: { zona_id: undefined, colonia: undefined }, error: "Elige tu colonia de la lista.", campo: "zona_id" };
  const t = limpiarTexto(colonia);
  let error = null;
  if (!t) error = "Escribe el nombre de tu colonia.";
  else if (t.length > LIMITES.colonia.max) error = `El nombre de la colonia puede tener hasta ${LIMITES.colonia.max} caracteres.`;
  else if (!RE_COLONIA.test(t) || letras(t) < LIMITES.colonia.min) error = "Escribe el nombre de tu colonia con letras (y números si lleva).";
  return { valor: { zona_id: undefined, colonia: t }, error, campo: error ? "colonia" : null };
}

/**
 * Nombre de una zona de entrega (panel → Zonas de entrega). Misma regla que la colonia guardada en el pedido
 * (colonia_valida() en SQL): 2–60 caracteres, texto limpio. Así una zona mal escrita no rompe crear_pedido_web.
 */
export function validarNombreZona(v) {
  const t = limpiarTexto(v);
  if (!t) return r(t, "Escribe el nombre de la colonia.");
  if (t.length < LIMITES.colonia.min) return r(t, `El nombre de la colonia debe tener al menos ${LIMITES.colonia.min} caracteres.`);
  if (t.length > LIMITES.colonia.max) return r(t, `El nombre de la colonia puede tener hasta ${LIMITES.colonia.max} caracteres.`);
  return r(t);
}

/** Dedicatoria en el pastel: máx. 40; letras, números y signos básicos (sin emojis: no se pueden escribir en un pastel). */
export function validarDedicatoria(v) {
  const t = limpiarTexto(v);
  if (t.length > LIMITES.dedicatoria) return r(t, `La dedicatoria puede tener hasta ${LIMITES.dedicatoria} caracteres.`);
  if (!RE_DEDICATORIA.test(t)) return r(t, "La dedicatoria solo puede llevar letras, números y signos básicos (sin emojis ni símbolos).");
  return r(t);
}

/** "¿Qué cambios o detalles quieres?": máx. 500. */
export function validarCambios(v) {
  const t = limpiarTexto(v);
  return t.length > LIMITES.cambios ? r(t, `Escribe los cambios en máximo ${LIMITES.cambios} caracteres.`) : r(t);
}

/** Notas / indicaciones de entrega: máx. 300. */
export function validarNotas(v) {
  const t = limpiarTexto(v);
  return t.length > LIMITES.notas ? r(t, `Escribe tus notas en máximo ${LIMITES.notas} caracteres.`) : r(t);
}

/** Notas internas del pedido (panel, solo para la dueña): varias líneas, limpias, máx. 1000 (CHECK pedidos_notas_validas). */
export function validarNotasPanel(v) {
  const t = limpiarTexto(v, { lineas: true });
  return t.length > LIMITES.notasPanel ? r(t, `Escribe las notas en máximo ${LIMITES.notasPanel} caracteres.`) : r(t);
}

/**
 * Valida el formulario de pedido completo (sitio y /api/pedido). d: { tipo, fecha, franja, entrega, zona_id, colonia,
 * direccion, nombre, telefono, correo, notas, aviso_privacidad, items: [{ clave, cantidad }], cotizacion: { dedicatoria, cambios } }.
 * Devuelve { datos (limpios), errores: { campo: mensaje } } con los campos en el orden del formulario.
 */
export function validarPedido(d) {
  const errores = {};
  const datos = { tipo: d.tipo };
  const poner = (campo, res) => { if (res.error && !errores[campo]) errores[campo] = res.error; return res.valor; };
  if (d.tipo !== "rebanadas" && d.tipo !== "pastel") errores.tipo = "Algún dato del pedido no es válido. Revisa el formulario.";

  if (d.tipo === "rebanadas") {
    const items = Array.isArray(d.items) ? d.items : [];
    if (!items.length || items.length > 20) errores.items = "Revisa las rebanadas de tu pedido.";
    const claves = new Set();
    datos.items = items.map((i) => {
      const clave = i && typeof i.clave === "string" ? i.clave.slice(0, 80) : "";
      if (!clave || claves.has(clave)) { if (!errores.items) errores.items = "Revisa las rebanadas de tu pedido."; }
      claves.add(clave);
      const c = validarCantidad(i && i.cantidad);
      if (c.error && !errores.items) errores.items = c.error;
      return { clave, cantidad: c.valor };
    });
  }
  datos.fecha = poner("fecha", validarFecha(d.fecha));
  datos.franja = poner("franja", validarFranja(d.franja));
  datos.entrega = poner("entrega", validarEntrega(d.entrega));
  if (datos.entrega === "domicilio") {
    const col = validarColonia(d.zona_id, d.colonia);
    if (col.error) errores[col.campo] = col.error;
    Object.assign(datos, col.valor);
    datos.direccion = poner("direccion", validarDireccion(d.direccion));
  }
  datos.nombre = poner("nombre", validarNombre(d.nombre));
  datos.telefono = poner("telefono", validarTelefono(d.telefono));
  datos.correo = poner("correo", validarCorreo(d.correo)) || undefined;
  // Pastel: las notas son las "Indicaciones de entrega" y solo existen con entrega a domicilio
  datos.notas = d.tipo === "pastel" && datos.entrega !== "domicilio" ? undefined : poner("notas", validarNotas(d.notas)) || undefined;
  if (d.tipo === "pastel") {
    const c = d.cotizacion && typeof d.cotizacion === "object" && !Array.isArray(d.cotizacion) ? d.cotizacion : null;
    if (!c) errores.cotizacion = "Faltan los datos de tu pastel. Vuelve al diseñador y elige las opciones.";
    else {
      datos.cotizacion = limpiarCotizacion(c);
      const ded = validarDedicatoria(c.dedicatoria);
      const cam = validarCambios(c.cambios);
      if (ded.error) errores.dedicatoria = ded.error;
      if (cam.error) errores.cambios = cam.error;
    }
  }
  if (d.aviso_privacidad !== true) errores.aviso_privacidad = "Para enviar tu pedido, acepta el aviso de privacidad.";
  return { datos, errores };
}

/** Cotización del pastel: textos limpios y acotados (resumen, tamaño, sabores, ocasión, dedicatoria, cambios…). */
export function limpiarCotizacion(c) {
  const out = {};
  for (const [k, v] of Object.entries(c).slice(0, 15)) {
    const clave = String(k).slice(0, 30);
    if (v === null || typeof v === "boolean") out[clave] = v;
    else if (typeof v === "number") out[clave] = Number.isFinite(v) ? v : null;
    else {
      const max = clave === "resumen" ? 900 : clave === "cambios" ? LIMITES.cambios : clave === "dedicatoria" ? LIMITES.dedicatoria : 200;
      out[clave] = limpiarTexto(String(v)).slice(0, max) || null;
    }
  }
  return out;
}

/** Contador "12/300" para mostrar bajo un campo. */
export const contador = (texto, max) => `${String(texto || "").length}/${max}`;
