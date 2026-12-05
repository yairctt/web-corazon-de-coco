// Logo de la marca para los correos (cliente, aviso a la dueña y plantilla de Supabase).
// - PNG de 240×240 (2x para pantallas retina) que se muestra a 120×120: en Gmail y Outlook no hay SVG ni fuentes de íconos.
// - Lo genera el build desde images/Logo.png en una ruta FIJA (sin hash), para que los correos ya enviados lo sigan viendo.
// - URL absoluta de producción: los correos se abren fuera del sitio.
const LOGO_CORREO = {
  archivo: "images/logo-correo.png", // dentro de dist/
  url: "https://www.corazondcoco.com/images/logo-correo.png",
  pixeles: 240,
  ancho: 120,
  alto: 120,
  alt: "Corazón de Coco",
};

/** <img> del logo listo para correo (centrado por la celda que lo contiene). El alt se ve con estilo si se bloquean imágenes. */
const logoHtml = () => `<img src="${LOGO_CORREO.url}" width="${LOGO_CORREO.ancho}" height="${LOGO_CORREO.alto}" alt="${LOGO_CORREO.alt}" ` +
  `style="display:block; margin:0 auto; width:${LOGO_CORREO.ancho}px; height:${LOGO_CORREO.alto}px; max-width:${LOGO_CORREO.ancho}px; border:0; outline:none; text-decoration:none; ` +
  "font-family:Georgia,'Times New Roman',serif; font-style:italic; font-size:24px; font-weight:700; line-height:" + LOGO_CORREO.alto + "px; color:#2E4057; text-align:center;\">";

module.exports = { LOGO_CORREO, logoHtml };
