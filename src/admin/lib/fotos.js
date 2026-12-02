// Fotos: elegir (cámara o galería), recortar en cuadrado (arrastrar y hacer zoom), comprimir y subir.
// Se comprimen en el teléfono a WebP de máximo 1600 px; si el navegador no sabe hacer WebP (Safari), a JPEG.
import { sb, q, ErrorPanel, urlFoto } from "./sb.js";
import { esc, toast } from "./ui.js";

const MAXIMO = 1600;
const LIMITE_BYTES = 2.9 * 1024 * 1024; // el bucket acepta hasta 3 MB

const slug = (t) => String(t || "foto").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/&/g, " y ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "foto";

/** Abre el selector de fotos. Debe llamarse directamente desde un toque (los navegadores lo exigen). */
function elegirArchivo() {
  return new Promise((resolver) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*"; // en iPhone ofrece "Tomar foto" o "Fototeca"
    input.style.display = "none";
    document.body.appendChild(input);
    input.addEventListener("change", () => { resolver(input.files[0] || null); input.remove(); }, { once: true });
    input.addEventListener("cancel", () => { resolver(null); input.remove(); }, { once: true });
    input.click();
  });
}

function cargarImagen(archivo) {
  return new Promise((resolver, rechazar) => {
    const url = URL.createObjectURL(archivo);
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolver({ img, url });
    img.onerror = () => { URL.revokeObjectURL(url); rechazar(new ErrorPanel("No se pudo abrir esa foto. Prueba con otra.")); };
    img.src = url; // los navegadores actuales respetan la orientación de la cámara (EXIF)
  });
}

/** Pantalla de recorte cuadrado. Devuelve un <canvas> con el recorte, o null si se canceló. */
function recortar(img) {
  return new Promise((resolver) => {
    const previo = document.activeElement;
    document.querySelectorAll(".toast").forEach((t) => t.remove());
    const capa = document.createElement("div");
    capa.className = "recorte";
    capa.setAttribute("role", "dialog");
    capa.setAttribute("aria-modal", "true");
    capa.setAttribute("aria-label", "Recortar foto");
    capa.innerHTML = `
      <header>
        <button type="button" class="btn-icono" data-r="cancelar" aria-label="Cancelar"><i class="fa fa-times"></i></button>
        <h2>Acomoda la foto</h2>
        <span style="width:44px"></span>
      </header>
      <div class="marco-recorte" tabindex="0" aria-label="Arrastra para mover la foto. Usa las flechas del teclado para moverla.">
        <div class="ventana"></div>
      </div>
      <div class="controles">
        <label><span class="sr-only">Zoom</span><input type="range" min="0" max="100" value="0" aria-label="Zoom"></label>
        <div class="botones">
          <button type="button" class="btn secundario" data-r="cancelar">Cancelar</button>
          <button type="button" class="btn rosa" data-r="listo">Usar foto</button>
        </div>
      </div>`;
    document.body.appendChild(capa);
    const marco = capa.querySelector(".marco-recorte");
    const ventana = capa.querySelector(".ventana");
    const rango = capa.querySelector("input[type=range]");
    img.alt = "";
    marco.appendChild(img);

    const iw = img.naturalWidth, ih = img.naturalHeight;
    let W, wx, wy, sMin, s, tx, ty;
    const medir = () => {
      const m = marco.getBoundingClientRect(), v = ventana.getBoundingClientRect();
      W = v.width; wx = v.left - m.left; wy = v.top - m.top;
      sMin = Math.max(W / iw, W / ih);
    };
    const limitar = () => {
      s = Math.min(Math.max(s, sMin), sMin * 5);
      tx = Math.min(wx, Math.max(tx, wx + W - iw * s));
      ty = Math.min(wy, Math.max(ty, wy + W - ih * s));
    };
    const pintar = () => {
      limitar();
      img.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
      rango.value = String(Math.round((Math.log(s / sMin) / Math.log(5)) * 100));
    };
    const zoomEn = (nuevo, cx, cy) => { // zoom manteniendo fijo el punto (cx, cy)
      const ix = (cx - tx) / s, iy = (cy - ty) / s;
      s = Math.min(Math.max(nuevo, sMin), sMin * 5);
      tx = cx - ix * s; ty = cy - iy * s;
      pintar();
    };
    medir();
    s = sMin; tx = wx + (W - iw * s) / 2; ty = wy + (W - ih * s) / 2;
    pintar();
    const alRedimensionar = () => { const cx = wx + W / 2, cy = wy + W / 2, ix = (cx - tx) / s, iy = (cy - ty) / s, rel = s / sMin; medir(); s = sMin * rel; tx = wx + W / 2 - ix * s; ty = wy + W / 2 - iy * s; pintar(); };
    window.addEventListener("resize", alRedimensionar);

    // Arrastrar con un dedo, pellizcar con dos
    const punteros = new Map();
    let inicio = null;
    const estado = () => {
      const p = [...punteros.values()];
      if (p.length === 1) return { x: p[0].x, y: p[0].y, d: 0 };
      const [a, b] = p;
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
    };
    const local = (e) => { const m = marco.getBoundingClientRect(); return { x: e.clientX - m.left, y: e.clientY - m.top }; };
    marco.addEventListener("pointerdown", (e) => {
      marco.setPointerCapture(e.pointerId);
      punteros.set(e.pointerId, local(e));
      inicio = { ...estado(), s, tx, ty };
    });
    marco.addEventListener("pointermove", (e) => {
      if (!punteros.has(e.pointerId)) return;
      punteros.set(e.pointerId, local(e));
      const ahora = estado();
      if (punteros.size >= 2 && inicio.d) {
        const nuevo = inicio.s * (ahora.d / inicio.d);
        const ix = (inicio.x - inicio.tx) / inicio.s, iy = (inicio.y - inicio.ty) / inicio.s;
        s = Math.min(Math.max(nuevo, sMin), sMin * 5);
        tx = ahora.x - ix * s; ty = ahora.y - iy * s;
      } else {
        tx = inicio.tx + (ahora.x - inicio.x); ty = inicio.ty + (ahora.y - inicio.y);
      }
      pintar();
    });
    const soltar = (e) => { punteros.delete(e.pointerId); inicio = punteros.size ? { ...estado(), s, tx, ty } : null; };
    marco.addEventListener("pointerup", soltar);
    marco.addEventListener("pointercancel", soltar);
    marco.addEventListener("wheel", (e) => { e.preventDefault(); const p = local(e); zoomEn(s * (e.deltaY < 0 ? 1.1 : 1 / 1.1), p.x, p.y); }, { passive: false });
    rango.addEventListener("input", () => zoomEn(sMin * Math.pow(5, Number(rango.value) / 100), wx + W / 2, wy + W / 2));
    marco.addEventListener("keydown", (e) => {
      const paso = 20, mov = { ArrowLeft: [paso, 0], ArrowRight: [-paso, 0], ArrowUp: [0, paso], ArrowDown: [0, -paso] }[e.key];
      if (mov) { e.preventDefault(); tx += mov[0]; ty += mov[1]; pintar(); }
      if (e.key === "+" || e.key === "=") zoomEn(s * 1.1, wx + W / 2, wy + W / 2);
      if (e.key === "-") zoomEn(s / 1.1, wx + W / 2, wy + W / 2);
    });

    const terminar = (listo) => {
      window.removeEventListener("resize", alRedimensionar);
      document.removeEventListener("keydown", escape, true);
      let canvas = null;
      if (listo) {
        const lado = W / s; // lado del recorte en píxeles de la foto original
        const sx = (wx - tx) / s, sy = (wy - ty) / s;
        const salida = Math.round(Math.min(MAXIMO, lado));
        canvas = document.createElement("canvas");
        canvas.width = canvas.height = salida;
        const ctx = canvas.getContext("2d");
        ctx.imageSmoothingQuality = "high";
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, salida, salida);
        ctx.drawImage(img, sx, sy, lado, lado, 0, 0, salida, salida);
      }
      capa.remove();
      if (previo && previo.focus) previo.focus({ preventScroll: true });
      resolver(canvas);
    };
    const escape = (e) => { if (e.key === "Escape") { e.stopPropagation(); terminar(false); } };
    document.addEventListener("keydown", escape, true);
    capa.addEventListener("click", (e) => { const b = e.target.closest("[data-r]"); if (b) terminar(b.dataset.r === "listo"); });
    capa.querySelector('[data-r="listo"]').focus();
  });
}

const aBlob = (canvas, tipo, calidad) => new Promise((r) => canvas.toBlob(r, tipo, calidad));

/** Comprime el recorte: WebP si el navegador puede; si no (Safari), JPEG. Siempre por debajo de 3 MB. */
async function comprimir(canvas) {
  for (const calidad of [0.82, 0.7, 0.55]) {
    let blob = await aBlob(canvas, "image/webp", calidad);
    let ext = "webp";
    if (!blob || blob.type !== "image/webp") { blob = await aBlob(canvas, "image/jpeg", calidad + 0.03); ext = "jpg"; }
    if (blob && blob.size <= LIMITE_BYTES) return { blob, ext, tipo: ext === "webp" ? "image/webp" : "image/jpeg" };
  }
  throw new ErrorPanel("La foto quedó demasiado pesada. Prueba con otra.");
}

async function huella(blob) {
  const buf = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(buf)].slice(0, 5).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Elegir → recortar → comprimir → subir. Llamar desde el clic de un botón.
 * carpeta: "rebanadas" | "productos" | "promos"; nombre: para el nombre del archivo.
 * Devuelve { ruta, vistaPrevia (object URL) } o null si se canceló.
 */
export async function elegirYSubirFoto({ carpeta, nombre }) {
  const archivo = await elegirArchivo();
  if (!archivo) return null;
  if (!/^image\//.test(archivo.type) && !/\.(jpe?g|png|webp|heic|heif|gif)$/i.test(archivo.name)) {
    throw new ErrorPanel("Ese archivo no es una foto.");
  }
  const { img, url } = await cargarImagen(archivo);
  try {
    const canvas = await recortar(img);
    if (!canvas) return null;
    toast("Subiendo foto…", { duracion: 1800 });
    const { blob, ext, tipo } = await comprimir(canvas);
    const ruta = `${carpeta}/${slug(nombre)}-${await huella(blob)}.${ext}`;
    await q(() => sb.storage.from("fotos").upload(ruta, blob, { contentType: tipo, cacheControl: "31536000", upsert: true }));
    return { ruta, vistaPrevia: URL.createObjectURL(blob) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Campo de foto para formularios: vista previa + botones. El valor (ruta) va en un input oculto. */
export function campoFoto({ nombre = "foto", ruta = "", url = "", etiqueta = "Foto" }) {
  return `
    <div class="campo">
      <span class="etiqueta">${esc(etiqueta)}</span>
      <div class="foto-campo">
        ${url ? `<img class="vista" src="${esc(url)}" alt="Foto actual" data-ruta="${esc(ruta)}">` : `<div class="vista vacia" aria-hidden="true"><i class="fa fa-camera"></i></div>`}
        <div class="botones">
          <button type="button" class="btn secundario chico" data-accion="elegir-foto"><i class="fa fa-camera"></i> ${ruta ? "Cambiar foto" : "Tomar o elegir foto"}</button>
          <span class="ayuda">Se recorta en cuadrado. Puedes mover y acercar la foto.</span>
        </div>
      </div>
      <input type="hidden" name="${esc(nombre)}" value="${esc(ruta)}">
    </div>`;
}

/** Conecta el botón de un campoFoto. alSubir(ruta) opcional. */
export function activarCampoFoto(form, { carpeta, nombreDe, alSubir }) {
  // Si se recuperó un borrador con otra foto, la vista previa muestra esa foto
  form.addEventListener("borrador-restaurado", () => {
    form.querySelectorAll(".foto-campo").forEach((caja) => {
      const oculto = caja.closest(".campo").querySelector('input[type="hidden"]');
      const vista = caja.querySelector(".vista");
      if (!oculto.value || vista.dataset.ruta === oculto.value) return;
      const img = document.createElement("img");
      img.className = "vista";
      img.alt = "Foto";
      img.dataset.ruta = oculto.value;
      img.src = urlFoto(oculto.value);
      vista.replaceWith(img);
      alSubir && alSubir(oculto.value);
    });
  });
  form.addEventListener("click", async (e) => {
    const b = e.target.closest('[data-accion="elegir-foto"]');
    if (!b) return;
    const caja = b.closest(".campo");
    try {
      const r = await elegirYSubirFoto({ carpeta, nombre: nombreDe() });
      if (!r) return;
      const oculto = caja.querySelector('input[type="hidden"]');
      oculto.value = r.ruta;
      const vista = caja.querySelector(".vista");
      const nueva = document.createElement("img");
      nueva.className = "vista";
      nueva.alt = "Foto nueva";
      nueva.dataset.ruta = r.ruta;
      nueva.src = r.vistaPrevia;
      vista.replaceWith(nueva);
      b.innerHTML = b.innerHTML.replace("Tomar o elegir foto", "Cambiar foto");
      oculto.dispatchEvent(new Event("change", { bubbles: true }));
      toast("Foto lista. No olvides guardar.");
      alSubir && alSubir(r.ruta);
    } catch (err) {
      toast(err.message || "No se pudo subir la foto.", { error: true });
    }
  });
}
