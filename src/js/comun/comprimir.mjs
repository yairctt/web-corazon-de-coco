// Compresión de fotos en el navegador (fotos de referencia del cliente en /disenar).
// Reduce a máximo 1600 px por lado y ~1 MB, en WebP; si el navegador no sabe codificar WebP desde un <canvas>
// (Safari en iPhone), en JPEG. Respeta la orientación de la cámara (EXIF) y aplana la transparencia en blanco.

export const LADO_MAXIMO = 1600;
export const OBJETIVO_BYTES = 1024 * 1024;   // ~1 MB
export const LIMITE_BYTES = 3 * 1024 * 1024; // el bucket acepta hasta 3 MB

/** Carga un archivo como imagen dibujable. Lanza Error("no-imagen") si el navegador no puede abrirla. */
async function abrir(archivo) {
  if (typeof createImageBitmap === "function") {
    try { return await createImageBitmap(archivo, { imageOrientation: "from-image" }); } catch (e) { /* se intenta con <img> */ }
  }
  return new Promise((resolver, rechazar) => {
    const url = URL.createObjectURL(archivo);
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolver(Object.assign(img, { _url: url }));
    img.onerror = () => { URL.revokeObjectURL(url); rechazar(new Error("no-imagen")); };
    img.src = url; // los navegadores actuales respetan la orientación EXIF
  });
}

const aBlob = (canvas, tipo, calidad) => new Promise((r) => canvas.toBlob(r, tipo, calidad));

/**
 * Devuelve { blob, tipo: "image/webp" | "image/jpeg", ancho, alto }.
 * Lanza Error("no-imagen") si no es una imagen legible y Error("muy-pesada") si no baja de 3 MB.
 */
export async function comprimirFoto(archivo, { lado = LADO_MAXIMO, objetivo = OBJETIVO_BYTES } = {}) {
  if (!archivo || (archivo.type && !/^image\//.test(archivo.type))) throw new Error("no-imagen");
  const img = await abrir(archivo);
  const w0 = img.width || img.naturalWidth, h0 = img.height || img.naturalHeight;
  if (!w0 || !h0) throw new Error("no-imagen");
  let escala = Math.min(1, lado / Math.max(w0, h0));
  let tipo = null;
  let mejor = null;
  try {
    for (let intento = 0; intento < 6; intento++) {
      const ancho = Math.max(1, Math.round(w0 * escala)), alto = Math.max(1, Math.round(h0 * escala));
      const canvas = document.createElement("canvas");
      canvas.width = ancho;
      canvas.height = alto;
      const c = canvas.getContext("2d");
      c.fillStyle = "#ffffff";
      c.fillRect(0, 0, ancho, alto);
      c.drawImage(img, 0, 0, ancho, alto);
      for (const calidad of [0.82, 0.72, 0.6]) {
        let blob = tipo !== "image/jpeg" ? await aBlob(canvas, "image/webp", calidad) : null;
        if (!blob || blob.type !== "image/webp") { tipo = "image/jpeg"; blob = await aBlob(canvas, "image/jpeg", calidad); }
        else tipo = "image/webp";
        if (!blob) throw new Error("no-imagen");
        if (!mejor || blob.size < mejor.blob.size) mejor = { blob, tipo, ancho, alto };
        if (blob.size <= objetivo) return mejor;
      }
      escala *= 0.8; // sigue pesada: más chica
    }
  } finally {
    if (img.close) img.close();
    if (img._url) URL.revokeObjectURL(img._url);
  }
  if (mejor && mejor.blob.size <= LIMITE_BYTES) return mejor;
  throw new Error("muy-pesada");
}
