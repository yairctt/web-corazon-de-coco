// Tamaños de pastel del cotizador (/disenar). Las claves son fijas: ajustes.precios_desde solo puede usar estas
// (CHECK ajustes_precios_desde_validos en la base de datos) y el panel muestra una fila por tamaño.
export const BUILDER_TAMANOS = {
  "mini": { nombre: "Mini / Pareja", porciones: "1 a 2 personas" },
  "chico": { nombre: "Chico", porciones: "8 a 10 personas" },
  "mediano": { nombre: "Mediano", porciones: "15 personas" },
  "grande": { nombre: "Grande", porciones: "20 personas" },
  "extra": { nombre: "Extra grande", porciones: "30 personas" },
  "fiesta": { nombre: "Fiesta / Pisos", porciones: "40+ personas" },
};
export const CLAVES_TAMANO = Object.keys(BUILDER_TAMANOS);

/** Precio "desde" de un tamaño según Ajustes ({ mini: 250, … }); null si no tiene. */
export function precioTamano(precios, clave) {
  const v = precios && typeof precios === "object" ? precios[clave] : null;
  const n = v === null || v === undefined || v === "" ? NaN : Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}
