// Migra el contenido actual del sitio a Supabase (se puede ejecutar varias veces sin duplicar nada).
//
//   node scripts/migrar-a-supabase.mjs dev
//   node scripts/migrar-a-supabase.mjs prod --confirmar-produccion
//   (agrega --simular para ver qué haría sin escribir nada)
//
// Origen:
//   - productos.json            -> categorias + productos (mismos slugs que las URLs publicadas)
//   - CATEGORIAS (site.config)  -> textos SEO de cada categoría
//   - data/antojos.json         -> rebanadas (la "clave" es el id que usa la bandeja de los clientes)
//   - images/fuentes/*          -> bucket "fotos" en WebP (máx. 1600 px, calidad 90; el build las optimiza después)
//
// Cada foto se sube una sola vez con el hash de su contenido en el nombre (fotos/migradas/<nombre>-<hash>.webp),
// así que volver a ejecutar el script no sube nada nuevo si las fotos no cambiaron.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import sharp from "sharp";
import { createClient } from "@supabase/supabase-js";
import { proyecto, tapador } from "./lib/entorno.mjs";
import { prepararCatalogo } from "./lib/contenido.mjs";
import { CATEGORIAS } from "./site.config.mjs";

const args = process.argv.slice(2);
const nombre = args[0];
const SIMULAR = args.includes("--simular");
if (!["dev", "prod"].includes(nombre)) {
  console.error("Uso: node scripts/migrar-a-supabase.mjs <dev|prod> [--simular] [--confirmar-produccion]");
  process.exit(2);
}
if (nombre === "prod" && !SIMULAR && !args.includes("--confirmar-produccion")) {
  console.error("Para escribir en PRODUCCIÓN agrega --confirmar-produccion.");
  process.exit(2);
}

const ROOT = process.cwd();
const p = proyecto(nombre);
const tapar = tapador();
const sb = createClient(p.url, p.secret, { auth: { persistSession: false, autoRefreshToken: false } });
const BUCKET = "fotos";
const leerJson = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), "utf8"));
const falla = (contexto, error) => { throw new Error(`${contexto}: ${error.message}`); };

// ----------------------------------------------------------------------------- fotos
const fotosSubidas = new Map(); // "images/x.webp" -> ruta en el bucket
let existentes = null;

async function listarMigradas() {
  if (existentes) return existentes;
  existentes = new Set();
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await sb.storage.from(BUCKET).list("migradas", { limit: 1000, offset });
    if (error) falla("listar fotos", error);
    data.forEach((f) => existentes.add(`migradas/${f.name}`));
    if (data.length < 1000) break;
  }
  return existentes;
}

async function subirFoto(rutaDatos) {
  if (fotosSubidas.has(rutaDatos)) return fotosSubidas.get(rutaDatos);
  const base = path.basename(rutaDatos).replace(/\.[a-z0-9]+$/i, "");
  const fuente = ["png", "jpg", "jpeg", "webp"].map((e) => path.join(ROOT, "images", "fuentes", `${base}.${e}`)).find(fs.existsSync);
  if (!fuente) throw new Error(`No hay foto fuente para ${rutaDatos} en images/fuentes/`);
  const buf = await sharp(fs.readFileSync(fuente))
    .rotate()
    .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 90 })
    .toBuffer();
  const hash = crypto.createHash("sha256").update(buf).digest("hex").slice(0, 10);
  const nombreSeguro = path.basename(base).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9_-]+/g, "-");
  const destino = `migradas/${nombreSeguro}-${hash}.webp`;
  if (!(await listarMigradas()).has(destino) && !SIMULAR) {
    const { error } = await sb.storage.from(BUCKET).upload(destino, buf, { contentType: "image/webp", cacheControl: "31536000", upsert: false });
    if (error && !/exists/i.test(error.message)) falla(`subir ${destino}`, error);
    existentes.add(destino);
    resumen.fotosNuevas++;
  }
  fotosSubidas.set(rutaDatos, destino);
  return destino;
}

// ----------------------------------------------------------------------------- migración
const resumen = { categorias: 0, productos: 0, rebanadas: 0, fotosNuevas: 0 };

async function upsert(tabla, filas, onConflict) {
  if (SIMULAR) return filas.map((f, i) => ({ id: `simulado-${i}`, ...f }));
  const { data, error } = await sb.from(tabla).upsert(filas, { onConflict, defaultToNull: false }).select();
  if (error) falla(tabla, error);
  return data;
}

try {
  console.log(`→ Proyecto: ${nombre === "prod" ? "PRODUCCIÓN" : "dev (pruebas)"}${SIMULAR ? " · SIMULACIÓN (no se escribe nada)" : ""}`);

  // 1. Categorías (en el orden de productos.json)
  const catalogo = prepararCatalogo(leerJson("productos.json"));
  const nombresCat = [...new Set(catalogo.map((x) => x.categoria))];
  const filasCat = nombresCat.map((nombreCat, i) => {
    const cfg = CATEGORIAS[nombreCat] || {};
    return {
      slug: catalogo.find((x) => x.categoria === nombreCat).catSlug,
      nombre: nombreCat,
      h1: cfg.h1 || null,
      titulo_seo: cfg.title || null,
      descripcion_seo: cfg.description || null,
      intro: cfg.intro || null,
      orden: i,
    };
  });
  const categorias = await upsert("categorias", filasCat, "slug");
  const idCategoria = new Map(categorias.map((c) => [c.slug, c.id]));
  resumen.categorias = categorias.length;

  // 2. Productos (mismos slugs que las URLs publicadas; orden dentro de su categoría)
  const ordenEnCategoria = new Map();
  const filasProd = [];
  for (const item of catalogo) {
    const orden = ordenEnCategoria.get(item.catSlug) || 0;
    ordenEnCategoria.set(item.catSlug, orden + 1);
    filasProd.push({
      categoria_id: idCategoria.get(item.catSlug),
      slug: item.slug,
      nombre: item.nombre,
      descripcion: item.descripcion || "",
      etiqueta: item.etiqueta || null,
      foto: await subirFoto(item.imagen),
      orden,
    });
  }
  resumen.productos = (await upsert("productos", filasProd, "categoria_id,slug")).length;

  // 3. Rebanadas
  const antojos = leerJson("data/antojos.json");
  const filasReb = [];
  for (const [i, a] of antojos.entries()) {
    filasReb.push({
      clave: a.id,
      nombre: a.nombre,
      descripcion: a.descripcion || "",
      precio: a.precio,
      foto: await subirFoto(a.imagen),
      etiqueta: a.badge || null,
      resaltada: !!a.esHot,
      disponible: a.disponible !== false,
      publicada: true,
      orden: i,
    });
  }
  resumen.rebanadas = (await upsert("rebanadas", filasReb, "clave")).length;

  // 4. Comprobación: las URLs en Supabase son exactamente las publicadas hoy
  if (!SIMULAR) {
    const pub = createClient(p.url, p.publishable, { auth: { persistSession: false } });
    const { data: prods, error } = await pub.from("productos").select("slug, categorias(slug)");
    if (error) falla("verificar URLs", error);
    const enSupabase = new Set(prods.map((x) => `/catalogo/${x.categorias.slug}/${x.slug}`));
    const actuales = catalogo.map((x) => x.url);
    const faltan = actuales.filter((u) => !enSupabase.has(u));
    if (faltan.length) throw new Error(`Estas URLs actuales no quedaron en Supabase: ${faltan.join(", ")}`);
    console.log(`Verificado: las ${actuales.length} URLs de producto actuales existen en Supabase con el mismo slug.`);
  }

  console.log(`Listo: ${resumen.categorias} categorías, ${resumen.productos} productos, ${resumen.rebanadas} rebanadas; ` +
    `${resumen.fotosNuevas} foto(s) nueva(s) subida(s) (${fotosSubidas.size} en total).`);
} catch (e) {
  console.error("Error:", tapar(e.message || e));
  process.exit(1);
}
