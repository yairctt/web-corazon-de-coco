// Diseño del catálogo y fotos de referencia del cliente en los pedidos.
// Las fotos viven en el bucket PRIVADO "referencias": se muestran con URLs firmadas que duran 10 minutos
// (se piden en lote al pintar y se renuevan solas) y se descargan con una URL firmada de 2 minutos.
import { sb, urlFoto } from "./sb.js";
import { esc, toast, abrirHoja } from "./ui.js";

const DURACION_S = 600;
const cache = new Map(); // ruta -> { url, vence }

/** URLs firmadas (con caché) para varias rutas. Devuelve Map ruta -> url. */
async function firmar(rutas) {
  const ahora = Date.now();
  const faltan = rutas.filter((r) => !(cache.get(r) && cache.get(r).vence > ahora + 30000));
  if (faltan.length) {
    const { data, error } = await sb.storage.from("referencias").createSignedUrls(faltan, DURACION_S);
    if (error) throw error;
    for (const x of data || []) if (x.signedUrl && !x.error) cache.set(x.path, { url: x.signedUrl, vence: ahora + DURACION_S * 1000 });
  }
  return new Map(rutas.filter((r) => cache.has(r)).map((r) => [r, cache.get(r).url]));
}

const nFotos = (p) => (Array.isArray(p.fotos_cliente) ? p.fotos_cliente.length : 0);
const sufijo = (n) => `${n} foto${n === 1 ? "" : "s"}`;

/** Chip corto para listas: "Basado en X" y "3 fotos". */
export function chipsReferencia(p) {
  const n = nFotos(p);
  return `${p.diseno ? `<span class="chip"><i class="fa fa-birthday-cake"></i> ${esc(p.diseno.nombre)}</span>` : ""}${n ? `<span class="chip ambar"><i class="fa fa-camera"></i> ${sufijo(n)}</span>` : ""}`;
}

/**
 * Bloque con el diseño del catálogo y las fotos del cliente en grande (tocar = verla completa y descargar).
 * Las <img> salen sin src: firmarFotos(contenedor) las completa.
 */
export function htmlReferencias(p) {
  const n = nFotos(p);
  if (!p.diseno && !n) return "";
  const d = p.diseno;
  return `<div class="referencias-pedido" data-referencias="${esc(p.id)}">
    ${d ? `<a class="diseno-ref" href="${esc(d.url || "#")}" target="_blank" rel="noopener">
        ${d.foto ? `<img src="${esc(urlFoto(d.foto))}" alt="" width="56" height="56" loading="lazy">` : ""}
        <span><small>Basado en el diseño</small><strong>${esc(d.nombre)}</strong></span><i class="fa fa-external-link"></i></a>` : ""}
    ${n ? `<p class="etiqueta-fotos"><i class="fa fa-camera"></i> ${n === 1 ? "Foto que mandó" : `${n} fotos que mandó`} el cliente</p>
      <div class="fotos-cliente n${n}">${p.fotos_cliente.map((ruta, i) => `
        <button type="button" class="foto-cliente" data-ver-foto="${i}" aria-label="Ver la foto ${i + 1} en grande">
          <img data-ref-ruta="${esc(ruta)}" alt="Foto ${i + 1} del cliente${p.folio ? ` (${esc(p.folio)})` : ""}" loading="lazy">
        </button>`).join("")}
      </div>` : ""}
  </div>`;
}

/** Completa las imágenes de fotos de clientes que haya en el contenedor (URLs firmadas en un solo pedido). */
export async function firmarFotos(contenedor) {
  const imgs = [...contenedor.querySelectorAll("img[data-ref-ruta]")];
  if (!imgs.length) return;
  try {
    const urls = await firmar([...new Set(imgs.map((i) => i.dataset.refRuta))]);
    for (const img of imgs) {
      const u = urls.get(img.dataset.refRuta);
      if (u) img.src = u;
      else img.closest(".foto-cliente")?.classList.add("sin-foto");
    }
  } catch {
    imgs.forEach((img) => img.closest(".foto-cliente")?.classList.add("sin-foto"));
  }
}

/** Nombre del archivo al descargar: CC-0012-foto-1.jpg */
const nombreArchivo = (p, ruta, i) => `${p.folio || "pedido"}-foto-${i + 1}.${ruta.split(".").pop()}`;

/** Guarda la foto en el teléfono: hoja de compartir con el archivo (iPhone: "Guardar imagen") o descarga. */
async function descargar(p, i, archivo) {
  const ruta = p.fotos_cliente[i];
  const nombre = nombreArchivo(p, ruta, i);
  if (archivo && navigator.canShare && navigator.canShare({ files: [archivo] })) {
    try { await navigator.share({ files: [archivo], title: nombre }); return; } catch (e) { if (e && e.name === "AbortError") return; }
  }
  const { data, error } = await sb.storage.from("referencias").createSignedUrl(ruta, 120, { download: nombre });
  if (error || !data) { toast("No se pudo descargar la foto. Intenta de nuevo.", { error: true }); return; }
  const a = document.createElement("a");
  a.href = data.signedUrl;
  a.download = nombre;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Visor a pantalla completa con flechas y "Descargar". */
async function abrirVisor(p, inicial) {
  const total = p.fotos_cliente.length;
  let i = inicial;
  let archivo = null; // la foto ya descargada (para compartirla sin esperar)
  const { hoja, cerrar } = abrirHoja(`
    <div class="visor-foto">
      <div class="visor-cabecera">
        <h2>${esc(p.folio || "Pedido")} · <span data-visor="n"></span></h2>
        <button type="button" class="btn-icono" data-visor="cerrar" aria-label="Cerrar"><i class="fa fa-times"></i></button>
      </div>
      <div class="visor-marco"><img data-visor="img" alt=""></div>
      <div class="botones visor-botones">
        ${total > 1 ? '<button type="button" class="btn secundario chico" data-visor="ant" aria-label="Foto anterior"><i class="fa fa-chevron-left"></i></button>' : ""}
        <button type="button" class="btn rosa" data-visor="descargar"><i class="fa fa-download"></i> Descargar</button>
        ${total > 1 ? '<button type="button" class="btn secundario chico" data-visor="sig" aria-label="Foto siguiente"><i class="fa fa-chevron-right"></i></button>' : ""}
      </div>
      <p class="nota">Las fotos son privadas: este enlace deja de funcionar en unos minutos.</p>
    </div>`, { etiqueta: "Foto del cliente" });
  hoja.classList.add("hoja-visor");
  const img = hoja.querySelector('[data-visor="img"]');
  const mostrar = async () => {
    const ruta = p.fotos_cliente[i];
    hoja.querySelector('[data-visor="n"]').textContent = `Foto ${i + 1} de ${total}`;
    img.alt = `Foto ${i + 1} del cliente`;
    archivo = null;
    try {
      const url = (await firmar([ruta])).get(ruta);
      img.src = url;
      const r = await fetch(url);
      if (r.ok) { const b = await r.blob(); archivo = new File([b], nombreArchivo(p, ruta, i), { type: b.type || "image/jpeg" }); }
    } catch { /* sin vista previa: "Descargar" usa la URL firmada */ }
  };
  hoja.addEventListener("click", (e) => {
    const b = e.target.closest("[data-visor]");
    if (!b) return;
    const a = b.dataset.visor;
    if (a === "cerrar") cerrar();
    if (a === "ant") { i = (i - 1 + total) % total; mostrar(); }
    if (a === "sig") { i = (i + 1) % total; mostrar(); }
    if (a === "descargar") descargar(p, i, archivo);
  });
  await mostrar();
}

/** Tocar una foto abre el visor. pedidoDe(id) devuelve el pedido de esa tarjeta. */
export function activarReferencias(contenedor, pedidoDe) {
  contenedor.addEventListener("click", (e) => {
    const b = e.target.closest("[data-ver-foto]");
    if (!b) return;
    const caja = b.closest("[data-referencias]");
    const p = caja && pedidoDe(caja.dataset.referencias);
    if (p && nFotos(p)) abrirVisor(p, Number(b.dataset.verFoto));
  });
}
