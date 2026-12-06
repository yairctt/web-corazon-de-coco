// Respaldo de todas las tablas del negocio (sin datos de cuentas de Auth) a un JSON en el bucket privado
// "respaldos", conservando las últimas copias. Lo usan el cron semanal (/api/respaldo) y las pruebas.
const { sb } = require("./supabase");

// Misma lista que el botón "Descargar respaldo" del panel (src/admin/pantallas/mantenimiento.js)
const TABLAS = ["ajustes", "ajustes_privados", "categorias", "productos", "rebanadas", "promociones", "pedidos", "pedido_items", "zonas_entrega", "fechas_bloqueadas", "redirecciones", "publicaciones"];
const CONSERVAR = 8;
const CARPETA = "semanal";
const LOTE = 1000;

async function leerTabla(tabla) {
  const filas = [];
  for (let desde = 0; ; desde += LOTE) {
    const r = await sb(`/rest/v1/${tabla}?select=*`, { clave: "secreta", headers: { Range: `${desde}-${desde + LOTE - 1}`, "Range-Unit": "items" } });
    if (!r.ok) throw new Error(`No se pudo leer ${tabla} (${r.status})`);
    const lote = await r.json();
    filas.push(...lote);
    if (lote.length < LOTE) return filas;
  }
}

/** Hace el respaldo y borra los viejos. Devuelve { archivo, conteos, borrados }. */
async function hacerRespaldo({ ahora = new Date(), carpeta = CARPETA, conservar = CONSERVAR } = {}) {
  const tablas = {};
  for (const t of TABLAS) tablas[t] = await leerTabla(t);
  const conteos = Object.fromEntries(Object.entries(tablas).map(([t, f]) => [t, f.length]));
  const contenido = { formato: "corazon-de-coco-respaldo", version: 1, creado_en: ahora.toISOString(), conteos, tablas };
  // Nombre ordenable por fecha y hora (UTC)
  const sello = ahora.toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const archivo = `${carpeta}/respaldo-${sello}.json`;
  const subida = await sb(`/storage/v1/object/respaldos/${archivo}`, {
    metodo: "POST", clave: "secreta", cuerpo: Buffer.from(JSON.stringify(contenido)),
    headers: { "Content-Type": "application/json", "x-upsert": "true" }, timeout: 30000,
  });
  if (!subida.ok) throw new Error(`No se pudo guardar el respaldo (${subida.status})`);

  // Conservar solo los más recientes
  const lista = await sb("/storage/v1/object/list/respaldos", {
    metodo: "POST", clave: "secreta", cuerpo: { prefix: `${carpeta}/`, limit: 1000, sortBy: { column: "name", order: "desc" } },
  });
  if (!lista.ok) throw new Error(`No se pudo listar los respaldos (${lista.status})`);
  const nombres = (await lista.json()).map((o) => o.name).filter((n) => /^respaldo-.*\.json$/.test(n)).sort().reverse();
  const viejos = nombres.slice(conservar).map((n) => `${carpeta}/${n}`);
  if (viejos.length) {
    const b = await sb("/storage/v1/object/respaldos", { metodo: "DELETE", clave: "secreta", cuerpo: { prefixes: viejos } });
    if (!b.ok) throw new Error(`No se pudieron borrar respaldos viejos (${b.status})`);
  }
  return { archivo, conteos, borrados: viejos.length };
}

module.exports = { hacerRespaldo, TABLAS, CONSERVAR };
