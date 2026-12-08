// Carga una temporada (categoría + productos + fotos) desde semillas/<carpeta>/<carpeta>.json.
//
//   node scripts/cargar-temporada.mjs dev navidad-2026
//   node scripts/cargar-temporada.mjs prod navidad-2026 --confirmar-produccion
//
// Correrlo otra vez actualiza lo que ya existe (no duplica): la categoría (fechas y textos de Inicio) y, de cada
// producto, foto, visible, destacado, descripción, presentaciones y sabores. El orden y el slug no se tocan.
// Las fotos se procesan como en el panel: recorte cuadrado al centro, máximo 1600 px, WebP (calidad 82), al bucket
// "fotos" en productos/<nombre>-<huella>.webp (la huella sale del contenido: correrlo otra vez no duplica fotos).
// La categoría se busca por slug y cada producto por su nombre dentro de la categoría.
// Por ahora se ignoran "fotos_extra" y "nota" (las notas se muestran al final).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import sharp from "sharp";
import { createClient } from "@supabase/supabase-js";
import { proyecto, tapador } from "./lib/entorno.mjs";
import { normalizarPresentaciones, normalizarSabores } from "../src/js/comun/presentaciones.mjs";

const args = process.argv.slice(2);
const [entorno, carpeta] = args;
const tapar = tapador();
if (!["dev", "prod"].includes(entorno) || !carpeta || !/^[a-z0-9-]+$/.test(carpeta)) {
  console.error("Uso: node scripts/cargar-temporada.mjs <dev|prod> <carpeta> [--confirmar-produccion]");
  process.exit(2);
}
if (entorno === "prod" && !args.includes("--confirmar-produccion")) {
  console.error("Para PRODUCCIÓN agrega --confirmar-produccion.");
  process.exit(2);
}

const dir = path.join(process.cwd(), "semillas", carpeta);
const semilla = JSON.parse(fs.readFileSync(path.join(dir, `${carpeta}.json`), "utf8"));
const p = proyecto(entorno);
const sb = createClient(p.url, p.secret, { auth: { persistSession: false, autoRefreshToken: false } });
const slug = (t) => String(t || "foto").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/&/g, " y ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "foto";
const ok = (r, que) => { if (r.error) throw new Error(`${que}: ${r.error.message}`); return r.data; };

/** Igual que el panel: cuadrado, ≤ 1600 px, WebP ≤ 2.9 MB. Devuelve la ruta en el bucket. */
async function subirFoto(archivo, nombre) {
  const origen = path.join(dir, archivo);
  if (!fs.existsSync(origen)) throw new Error(`No existe la foto ${archivo}`);
  const img = sharp(origen).rotate();
  const { width, height } = await img.metadata().then((m) => (m.orientation >= 5 ? { width: m.height, height: m.width } : m));
  const lado = Math.min(width, height, 1600);
  let buf;
  for (const quality of [82, 70, 55]) {
    buf = await sharp(origen).rotate().resize(lado, lado, { fit: "cover", position: "centre" }).flatten({ background: "#ffffff" }).webp({ quality }).toBuffer();
    if (buf.length <= 2.9 * 1024 * 1024) break;
  }
  const ruta = `productos/${slug(nombre)}-${crypto.createHash("sha256").update(buf).digest("hex").slice(0, 10)}.webp`;
  ok(await sb.storage.from("fotos").upload(ruta, buf, { contentType: "image/webp", cacheControl: "31536000", upsert: true }), `Foto ${archivo}`);
  return ruta;
}

async function main() {
  console.log(`→ Proyecto: ${entorno === "prod" ? "PRODUCCIÓN" : "dev (pruebas)"} · temporada «${semilla.categoria.nombre}»`);
  const c = semilla.categoria;
  const filaCat = {
    nombre: c.nombre, temporada: c.temporada !== false, activa_desde: c.activa_desde || null, activa_hasta: c.activa_hasta || null,
    mostrar_en_inicio: !!c.mostrar_en_inicio, texto_inicio: c.texto_inicio || null,
  };
  let cat = ok(await sb.from("categorias").select("id, slug, orden").eq("slug", c.slug).maybeSingle(), "Categoría");
  if (cat) {
    ok(await sb.from("categorias").update(filaCat).eq("id", cat.id), "Actualizar categoría");
    console.log(`  Categoría ya existía (/catalogo/${cat.slug}): actualizada`);
  } else {
    const ultima = ok(await sb.from("categorias").select("orden").order("orden", { ascending: false }).limit(1), "Orden");
    cat = ok(await sb.from("categorias").insert({ ...filaCat, slug: c.slug, visible: true, orden: ((ultima[0] && ultima[0].orden) || 0) + 10 })
      .select("id, slug").single(), "Crear categoría");
    console.log(`  Categoría creada: /catalogo/${cat.slug}`);
  }

  const existentes = ok(await sb.from("productos").select("id, nombre, orden, descripcion, presentaciones, sabores, visible, destacado, foto").eq("categoria_id", cat.id), "Productos");
  const porNombre = new Map(existentes.map((x) => [slug(x.nombre), x]));
  let orden = Math.max(0, ...existentes.map((x) => x.orden || 0));
  const resumen = { creados: 0, actualizados: 0, iguales: 0 };
  const notas = [];
  for (const prod of semilla.productos) {
    if (prod.nota) notas.push(`${prod.nombre}: ${prod.nota}`);
    if (prod.fotos_extra?.length) notas.push(`${prod.nombre}: fotos extra sin cargar (${prod.fotos_extra.join(", ")})`);
    const ya = porNombre.get(slug(prod.nombre));
    // Nada se descarta en silencio: si una presentación o un sabor no cumple las reglas, se detiene
    const pres = normalizarPresentaciones(prod.presentaciones), sab = normalizarSabores(prod.sabores);
    if (pres.length !== (prod.presentaciones || []).length || sab.length !== (prod.sabores || []).length) {
      throw new Error(`${prod.nombre}: alguna presentación o sabor no cumple las reglas (nombre vacío o muy largo, precio inválido). Corrige la semilla.`);
    }
    const fila = {
      nombre: prod.nombre, categoria_id: cat.id, descripcion: prod.descripcion || "",
      presentaciones: normalizarPresentaciones(prod.presentaciones), sabores: normalizarSabores(prod.sabores),
      visible: prod.visible !== false, destacado: !!prod.destacado,
      foto: prod.foto ? await subirFoto(prod.foto, prod.nombre) : null,
    };
    if (ya) {
      const cambios = ["descripcion", "presentaciones", "sabores", "visible", "destacado", "foto"].filter((k) => JSON.stringify(fila[k]) !== JSON.stringify(ya[k] ?? null));
      if (!cambios.length) { resumen.iguales++; continue; }
      ok(await sb.from("productos").update(fila).eq("id", ya.id), `Actualizar ${prod.nombre}`);
      resumen.actualizados++;
      console.log(`  Actualizado: ${prod.nombre} (${cambios.join(", ")})`);
      continue;
    } else {
      orden += 10;
      ok(await sb.from("productos").insert({ ...fila, orden }), `Crear ${prod.nombre}`);
      resumen.creados++;
    }
    console.log(`  Creado: ${prod.nombre}${fila.foto ? "" : " (sin foto: no se publica)"}${fila.visible ? "" : " (oculto)"}`);
  }
  console.log(`Listo: ${resumen.creados} creados, ${resumen.actualizados} actualizados, ${resumen.iguales} sin cambios.`);
  if (notas.length) console.log(`\nNotas de la semilla (no se cargaron):\n${notas.map((n) => `  - ${n}`).join("\n")}`);
  console.log("\nPara verlo en el sitio: «Publicar cambios» en el panel (o npm run build en local).");
}

main().catch((e) => { console.error(tapar(e.message)); process.exit(1); });
