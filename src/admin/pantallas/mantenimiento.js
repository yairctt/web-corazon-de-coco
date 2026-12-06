// Respaldos y fotos: descargar un respaldo ahora, bajar los respaldos semanales y borrar fotos que ya no se usan.
import { sb, q, urlFoto } from "../lib/sb.js";
import { $, esc, toast, confirmar, ocupado, esqueletos, errorConReintento, momento } from "../lib/ui.js";

// Misma lista que el respaldo semanal (api/_lib/respaldo.js)
const TABLAS = ["ajustes", "ajustes_privados", "categorias", "productos", "rebanadas", "promociones", "pedidos", "pedido_items", "zonas_entrega", "fechas_bloqueadas", "redirecciones", "publicaciones"];
const CARPETAS_FOTOS = ["migradas", "rebanadas", "productos", "promos"];
// Las fotos subidas hace menos de 48 h no se tocan (pueden estar en un formulario sin guardar en otro teléfono).
// #/respaldos?horas=N cambia ese margen (lo usan las pruebas).
const HORAS_RECIENTES = 48;
const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function descargar(nombre, blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

async function leerTabla(tabla) {
  const filas = [];
  for (let desde = 0; ; desde += 1000) {
    const lote = await q(() => sb.from(tabla).select("*").range(desde, desde + 999));
    filas.push(...lote);
    if (lote.length < 1000) return filas;
  }
}

async function listarTodo(bucket, carpeta) {
  const archivos = [];
  for (let offset = 0; ; offset += 1000) {
    const lote = await q(() => sb.storage.from(bucket).list(carpeta, { limit: 1000, offset, sortBy: { column: "name", order: "asc" } }));
    archivos.push(...lote.filter((f) => f.id).map((f) => ({ ...f, ruta: `${carpeta}/${f.name}` })));
    if (lote.length < 1000) return archivos;
  }
}

/** Rutas de fotos que aparecen en borradores sin guardar de este teléfono. */
function fotosEnBorradores() {
  const rutas = new Set();
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith("cdc-borrador:")) continue;
      const v = (JSON.parse(localStorage.getItem(k)) || {}).v || {};
      if (v.foto) rutas.add(v.foto);
    }
  } catch { /* nada */ }
  return rutas;
}

export async function pantalla(ctx) {
  ctx.titulo("Respaldos y fotos");
  ctx.volver("#/mas");
  ctx.main.innerHTML = `
    <section class="tarjeta seccion">
      <h2 class="titulo-seccion"><i class="fa fa-download"></i> Respaldo</h2>
      <p class="nota" style="margin-bottom:12px">Un archivo con todo: catálogo, rebanadas, promociones, ajustes, pedidos y fechas bloqueadas. Guárdalo en tu teléfono o en la nube.</p>
      <button type="button" class="btn bloque" data-accion="respaldo-ahora"><i class="fa fa-download"></i> Descargar respaldo</button>
    </section>
    <section class="seccion">
      <h2 class="titulo-seccion"><i class="fa fa-history"></i> Respaldos automáticos</h2>
      <p class="nota" style="margin-bottom:10px">Cada lunes se guarda uno solo. Se conservan los últimos 8.</p>
      <div id="semanales">${esqueletos(2)}</div>
    </section>
    <section class="tarjeta seccion">
      <h2 class="titulo-seccion"><i class="fa fa-picture-o"></i> Fotos sin usar</h2>
      <p class="nota" style="margin-bottom:12px">Las fotos que cambiaste se quedan guardadas. Aquí puedes buscar las que ya no usa ningún producto, rebanada ni promoción y borrarlas.</p>
      <div id="huerfanas"><button type="button" class="btn secundario bloque" data-accion="buscar-fotos"><i class="fa fa-search"></i> Buscar fotos sin usar</button></div>
    </section>`;

  // --- Respaldos semanales (bucket privado; se descargan con un enlace firmado de 1 minuto)
  const cajaSemanales = $("#semanales", ctx.main);
  const cargarSemanales = async () => {
    try {
      const lista = (await listarTodo("respaldos", "semanal")).sort((a, b) => b.name.localeCompare(a.name));
      if (!ctx.vigente()) return;
      cajaSemanales.innerHTML = lista.length ? `<ul class="lista">${lista.map((f) => `
        <li class="fila">
          <i class="fa fa-file-text-o" style="color:var(--rosa-presionado);font-size:1.3rem"></i>
          <div class="cuerpo"><div class="nombre">${esc(momento(f.created_at))}</div><div class="detalle">${kb((f.metadata && f.metadata.size) || 0)}</div></div>
          <button type="button" class="btn secundario chico" data-accion="bajar-semanal" data-ruta="${esc(f.ruta)}" data-nombre="${esc(f.name)}" aria-label="Descargar respaldo del ${esc(momento(f.created_at))}"><i class="fa fa-download"></i></button>
        </li>`).join("")}</ul>` : '<div class="vacio"><p>Todavía no hay respaldos automáticos. El primero se guarda el próximo lunes.</p></div>';
    } catch (e) {
      if (ctx.vigente()) errorConReintento(cajaSemanales, e, cargarSemanales);
    }
  };

  // --- Fotos sin usar
  const cajaHuerfanas = $("#huerfanas", ctx.main);
  let huerfanas = [];
  const buscarHuerfanas = async (boton) => {
    await ocupado(boton, async () => {
      const [archivos, productos, rebanadas, promos] = await Promise.all([
        Promise.all(CARPETAS_FOTOS.map((c) => listarTodo("fotos", c))).then((l) => l.flat()),
        q(() => sb.from("productos").select("foto")),
        q(() => sb.from("rebanadas").select("foto")),
        q(() => sb.from("promociones").select("foto")),
      ]);
      const usadas = new Set([...productos, ...rebanadas, ...promos].map((x) => x.foto).filter(Boolean));
      const enBorrador = fotosEnBorradores();
      const horas = Number.isFinite(Number(ctx.query.horas)) && Number(ctx.query.horas) >= 0 ? Number(ctx.query.horas) : HORAS_RECIENTES;
      const limite = Date.now() - horas * 3600 * 1000;
      huerfanas = archivos.filter((f) => !usadas.has(f.ruta) && !enBorrador.has(f.ruta) && Date.parse(f.created_at) < limite);
    });
    if (!ctx.vigente()) return;
    if (!huerfanas.length) {
      cajaHuerfanas.innerHTML = '<div class="aviso verde" role="status"><i class="fa fa-check-circle"></i><span>No hay fotos sin usar.</span></div>';
      return;
    }
    const total = huerfanas.reduce((s, f) => s + ((f.metadata && f.metadata.size) || 0), 0);
    cajaHuerfanas.innerHTML = `
      <p style="margin-bottom:10px"><strong>${huerfanas.length} foto${huerfanas.length === 1 ? "" : "s"} sin usar</strong> (${kb(total)})</p>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:12px">
        ${huerfanas.slice(0, 12).map((f) => `<img class="foto-mini" style="width:100%;height:auto;aspect-ratio:1" src="${esc(urlFoto(f.ruta))}" alt="" loading="lazy">`).join("")}
      </div>
      ${huerfanas.length > 12 ? `<p class="nota" style="margin-bottom:12px">y ${huerfanas.length - 12} más.</p>` : ""}
      <button type="button" class="btn peligro bloque" data-accion="borrar-fotos"><i class="fa fa-trash"></i> Borrar ${huerfanas.length} foto${huerfanas.length === 1 ? "" : "s"}</button>`;
  };

  ctx.main.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-accion]");
    if (!b) return;
    try {
      if (b.dataset.accion === "respaldo-ahora") {
        await ocupado(b, async () => {
          const tablas = {};
          for (const t of TABLAS) tablas[t] = await leerTabla(t);
          const ahora = new Date();
          const contenido = { formato: "corazon-de-coco-respaldo", version: 1, creado_en: ahora.toISOString(), conteos: Object.fromEntries(Object.entries(tablas).map(([t, f]) => [t, f.length])), tablas };
          const fecha = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(ahora);
          descargar(`respaldo-corazon-de-coco-${fecha}.json`, new Blob([JSON.stringify(contenido, null, 1)], { type: "application/json" }));
        });
        toast("Respaldo descargado");
      }
      if (b.dataset.accion === "bajar-semanal") {
        const { signedUrl } = await q(() => sb.storage.from("respaldos").createSignedUrl(b.dataset.ruta, 60, { download: b.dataset.nombre }));
        location.href = signedUrl;
      }
      if (b.dataset.accion === "buscar-fotos") await buscarHuerfanas(b);
      if (b.dataset.accion === "borrar-fotos") {
        const si = await confirmar({
          titulo: `¿Borrar ${huerfanas.length} foto${huerfanas.length === 1 ? "" : "s"}?`,
          texto: "Ningún producto, rebanada ni promoción las usa. No se puede deshacer: si algún día restauras un respaldo antiguo, esas fotos ya no estarán.",
          si: "Borrar fotos", peligro: true,
        });
        if (!si) return;
        await ocupado(b, async () => {
          const rutas = huerfanas.map((f) => f.ruta);
          for (let i = 0; i < rutas.length; i += 100) await q(() => sb.storage.from("fotos").remove(rutas.slice(i, i + 100)));
        });
        toast(`Listo: ${huerfanas.length} foto${huerfanas.length === 1 ? "" : "s"} borrada${huerfanas.length === 1 ? "" : "s"}`);
        huerfanas = [];
        cajaHuerfanas.innerHTML = '<div class="aviso verde" role="status"><i class="fa fa-check-circle"></i><span>Fotos borradas.</span></div>';
      }
    } catch (err) { toast(err.message || "Algo salió mal.", { error: true }); }
  });
  await cargarSemanales();
}
