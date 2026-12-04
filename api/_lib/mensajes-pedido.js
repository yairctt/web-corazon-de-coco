// Códigos de error de crear_pedido_web (y de /api/pedido) -> { estado HTTP, mensaje para el cliente, campo }.
// `campo` permite marcar el campo del formulario que hay que revisar.
const MENSAJES = {
  // Límites y verificación
  limite_conexion: [429, "Recibimos varios pedidos desde esta conexión. Espera un rato o escríbenos por WhatsApp."],
  limite_telefono: [429, "Ya recibimos varios pedidos con este número hoy. Escríbenos por WhatsApp y te ayudamos."],
  verificacion: [403, "No pudimos comprobar que no eres un robot. Intenta de nuevo."],
  origen: [403, "No se pudo enviar el pedido desde aquí."],
  datos_invalidos: [400, "Algún dato del pedido no es válido. Revisa el formulario."],
  // Datos del cliente
  nombre_invalido: [422, "Revisa tu nombre: de 2 a 60 letras (puede llevar espacios, punto, guion o apóstrofo).", "nombre"],
  telefono_invalido: [422, "Revisa tu número de WhatsApp: deben ser 10 dígitos.", "telefono"],
  falta_aviso_privacidad: [422, "Para enviar tu pedido, acepta el aviso de privacidad.", "aviso_privacidad"],
  correo_invalido: [422, "Revisa el correo: debe verse como nombre@ejemplo.com, sin espacios.", "correo"],
  notas_largas: [422, "Escribe tus notas en máximo 300 caracteres.", "notas"],
  // Fecha y horario
  fecha_invalida: [422, "Elige la fecha de tu pedido.", "fecha"],
  fecha_pasada: [409, "Esa fecha ya pasó. Elige otra.", "fecha"],
  cerrado: [409, "Por ahora no estamos tomando pedidos para esa fecha.", "fecha"],
  fecha_bloqueada: [409, "Ese día ya no tenemos disponibilidad. Elige otra fecha.", "fecha"],
  dia_lleno: [409, "Ese día ya se llenó la agenda de pasteles. Elige otra fecha.", "fecha"],
  dia_cerrado: [409, "Ese día no abrimos. Elige otro día.", "fecha"],
  hora_limite_pasada: [409, "Ya no alcanzamos a preparar pedidos para hoy. Elige mañana.", "fecha"],
  rebanadas_solo_hoy_o_manana: [409, "Las rebanadas se piden para hoy o mañana.", "fecha"],
  falta_anticipacion: [409, "Los pasteles se piden con anticipación. Elige una fecha más adelante.", "fecha"],
  fecha_muy_lejana: [409, "Todavía no abrimos la agenda para esa fecha.", "fecha"],
  franja_invalida: [409, "Elige uno de los horarios disponibles.", "franja"],
  // Entrega
  entrega_invalida: [422, "Elige cómo quieres recibir tu pedido.", "entrega"],
  sin_domicilio: [409, "Ese día no hay entrega a domicilio. Puedes pasar a recogerlo.", "entrega"],
  direccion_invalida: [422, "Escribe la dirección completa: calle, número y referencias.", "direccion"],
  zona_invalida: [409, "Elige tu colonia de la lista.", "zona_id"],
  colonia_invalida: [422, "Escribe el nombre de tu colonia.", "colonia"],
  // Productos
  items_invalidos: [409, "Revisa las rebanadas de tu pedido: alguna ya no está disponible."],
  sin_existencias: [409, "Ya no nos alcanzan las piezas de alguna rebanada. Ajusta las cantidades de tu bandeja."],
  tipo_invalido: [400, "Algún dato del pedido no es válido. Revisa el formulario."],
  cotizacion_invalida: [422, "Faltan los datos de tu pastel. Vuelve al diseñador y elige las opciones."],
  dedicatoria_invalida: [422, "Revisa la dedicatoria: hasta 40 caracteres, con letras, números y signos básicos (sin emojis).", "dedicatoria"],
  cambios_invalidos: [422, "Escribe los cambios en máximo 500 caracteres.", "cambios"],
  fotos_invalidas: [409, "No encontramos tus fotos de referencia. Vuelve a tocar “Enviar pedido” o mándalas por WhatsApp."],
};

function mensajePedido(codigo) {
  const [estado, mensaje, campo] = MENSAJES[codigo] || [500, "No pudimos guardar tu pedido. Intenta de nuevo o escríbenos por WhatsApp."];
  return { estado, mensaje, campo: campo || null, codigo: MENSAJES[codigo] ? codigo : "error" };
}

module.exports = { mensajePedido, MENSAJES };
