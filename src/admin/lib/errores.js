// Mensajes sin tecnicismos para los errores de Supabase. Módulo puro (sin navegador): lo usa sb.js y lo prueban
// las pruebas de la base de datos (tests/validacion-db.test.mjs) con errores reales de dev.

// Reglas de la base de datos (código P0001 con un mensaje corto)
const REGLAS_P0001 = {
  sin_existencias: "No alcanzan las piezas de una rebanada. Ajusta el inventario en “Hoy” o la cantidad.",
  rebanada_no_existe: "Esa rebanada ya no existe.",
  cantidad_invalida: "La cantidad no es válida (de 0 a 999).",
  motivo_invalido: "Algo salió mal. Intenta de nuevo.",
};

// CHECK de cada tabla (código 23514). Clave = nombre de la restricción en la base de datos: las que no tienen
// nombre propio se llaman <tabla>_<columna>_check (o <tabla>_check si usan varias columnas).
const SLUG = "La dirección web (slug) solo puede llevar minúsculas sin acentos, números y guiones (ej. pastel-de-fresas).";
export const MENSAJES_CHECK = {
  // Pedidos
  pedidos_cliente_valido: "Revisa el nombre del cliente: de 2 a 60 letras (puede llevar espacios, punto, guion o apóstrofo).",
  pedidos_cliente_check: "Escribe el nombre del cliente.",
  pedidos_telefono_valido: "Revisa el teléfono: deben ser 10 dígitos.",
  pedidos_correo_valido: "Revisa el correo: debe verse como nombre@ejemplo.com, sin espacios.",
  pedidos_motivo_valido: "El motivo es muy largo o tiene caracteres no permitidos (máximo 200).",
  pedidos_direccion_valida: "Revisa la dirección: de 5 a 200 caracteres.",
  pedidos_colonia_valida: "Revisa la colonia: de 2 a 60 caracteres.",
  pedidos_notas_validas: "Las notas son muy largas (máximo 1000 caracteres).",
  pedidos_cotizacion_textos: "La dedicatoria o los cambios del pastel no tienen un formato válido.",
  pedidos_total_check: "El total no puede ser negativo.",
  pedidos_anticipo_check: "El anticipo no puede ser negativo.",
  pedidos_costo_envio_check: "El costo de envío no puede ser negativo.",
  pedidos_precio_referencia_check: "El precio de referencia no puede ser negativo.",
  pedidos_franja_check: "El horario del pedido no es válido.",
  pedidos_fotos_cliente_check: "Un pedido puede tener máximo 3 fotos de referencia.",
  pedidos_estado_check: "Ese estado del pedido no existe.",
  pedidos_entrega_check: "Elige si el pedido se recoge o es a domicilio.",
  pedido_items_cantidad_check: "Cada rebanada puede llevar de 1 a 20 piezas.",
  pedido_items_precio_check: "El precio de la rebanada no puede ser negativo.",
  // Catálogo
  categorias_slug_check: SLUG,
  categorias_nombre_check: "Escribe el nombre de la categoría.",
  productos_slug_check: SLUG,
  productos_nombre_check: "Escribe el nombre del producto.",
  productos_precio_desde_check: "El precio “desde” no puede ser negativo.",
  rebanadas_clave_check: SLUG,
  rebanadas_nombre_check: "Escribe el nombre de la rebanada.",
  rebanadas_precio_check: "El precio de la rebanada no puede ser negativo.",
  rebanadas_stock_check: "Las piezas no pueden ser negativas.",
  // Promociones
  promociones_titulo_check: "Escribe el título de la promoción.",
  promociones_check: "La fecha de fin debe ser después de la de inicio.",
  // Entrega
  zonas_entrega_nombre_valido: "Revisa el nombre de la colonia: de 2 a 60 caracteres, sin espacios dobles.",
  zonas_entrega_nombre_check: "Escribe el nombre de la colonia.",
  zonas_entrega_costo_check: "El costo de envío no puede ser negativo.",
  fechas_bloqueadas_tipo_check: "Ese tipo de bloqueo no existe.",
  // Ajustes
  ajustes_dias_anticipacion_check: "Los días de anticipación van de 0 a 60.",
  ajustes_capacidad_por_dia_check: "Los pedidos por día deben ser un número mayor que 0, o vacío.",
  ajustes_whatsapp_check: "Revisa el WhatsApp del negocio: de 10 a 15 dígitos.",
  ajustes_anticipo_porcentaje_check: "El anticipo debe ser un porcentaje de 0 a 100.",
  ajustes_rebanadas_limite_minutos_check: "Elige una hora límite válida para las rebanadas.",
  ajustes_precios_desde_validos: "Revisa los precios “desde”: cada uno debe ser un número de 0 o más.",
  // Redirecciones
  redirecciones_check: "Una redirección no puede llevar a la misma página.",
  redirecciones_origen_check: "La dirección de origen debe empezar con /.",
  redirecciones_destino_check: "La dirección de destino debe empezar con /.",
};

// Restricciones de pedidos que pueden fallar al cambiarle el estado a un pedido anterior a esas reglas
const DE_PEDIDO_ANTERIOR = /^pedidos_(cliente_valido|telefono_valido|direccion_valida|colonia_valida|notas_validas|cotizacion_textos|motivo_valido)$/;

/** Mensaje para un CHECK que no se cumplió (código 23514). */
export function mensajeCheck(msg) {
  const texto = String(msg || "");
  const nombre = (texto.match(/check constraint "([^"]+)"/) || [])[1]
    || Object.keys(MENSAJES_CHECK).find((k) => texto.includes(k));
  if (nombre && MENSAJES_CHECK[nombre]) {
    return DE_PEDIDO_ANTERIOR.test(nombre) ? `${MENSAJES_CHECK[nombre]} Si es un pedido anterior, ábrelo, corrige ese dato y guarda.` : MENSAJES_CHECK[nombre];
  }
  return "Algún dato no es válido. Revisa los campos marcados.";
}

/** Mensaje sin tecnicismos para un error de Supabase (sin red: el de "sin conexión" lo decide sb.js). */
export function mensajeErrorBase(e) {
  if (!e) return "Algo salió mal. Intenta de nuevo.";
  const msg = String(e.message || "");
  if (e.code === "P0001" && REGLAS_P0001[msg]) return REGLAS_P0001[msg];
  switch (e.code) {
    case "23505": return "Ya existe uno con ese nombre o dirección. Usa otro.";
    case "23503": return "No se puede borrar porque otros datos dependen de él (por ejemplo, una categoría con productos).";
    case "23514": return mensajeCheck(msg);
    case "42501": return "Tu cuenta no tiene permiso para hacer esto.";
  }
  if (/Payload too large|exceeded the maximum allowed size/i.test(msg)) return "La foto es demasiado pesada. Intenta con otra.";
  if (/mime type|not supported/i.test(msg)) return "Ese tipo de archivo no se puede subir. Usa una foto JPG o WebP.";
  if (/Invalid login credentials/i.test(msg)) return "El correo o la contraseña no coinciden.";
  if (/Email rate limit|rate limit/i.test(msg)) return "Demasiados intentos seguidos. Espera unos minutos e intenta de nuevo.";
  return "Algo salió mal. Intenta de nuevo.";
}
