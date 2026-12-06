// "Precio desde" en el sitio: formato, tarjeta del catálogo, página del producto y JSON-LD (sin base de datos).
import { test } from "node:test";
import assert from "node:assert/strict";
import { textoPrecioDesde } from "../src/js/comun/sitio.mjs";
import { tarjetaProducto, paginaProducto, catalogoDesdeSupabase } from "../scripts/lib/contenido.mjs";

const img = () => "<img>";
const SITE = { url: "https://www.corazondcoco.com", nombre: "Corazón de Coco", whatsapp: "520000000000" };
const item = (precioDesde) => ({
  nombre: "Pastel de prueba", descripcion: "Rico", etiqueta: null, imagen: "x.webp", imagenEstable: "/images/x.webp",
  ogImagen: "/images/og/x.jpg", categoria: "Pasteles", catSlug: "pasteles", slug: "pastel-de-prueba",
  url: "/catalogo/pasteles/pastel-de-prueba", precioDesde,
});
const producto = (html) => JSON.parse(html.match(/<script type="application\/ld\+json">(.*)<\/script>/)[1])["@graph"].find((x) => x["@type"] === "Product");

test("formato: MXN, sin decimales si son .00, vacío si no hay valor", () => {
  assert.equal(textoPrecioDesde(450), "Desde $450");
  assert.equal(textoPrecioDesde("450.00"), "Desde $450");
  assert.equal(textoPrecioDesde(1250), "Desde $1,250");
  assert.equal(textoPrecioDesde(1250.5), "Desde $1,250.50");
  for (const v of [null, undefined, "", "abc", -1]) assert.equal(textoPrecioDesde(v), "");
});

test("catalogoDesdeSupabase pasa precio_desde", () => {
  const [p] = catalogoDesdeSupabase([{ id: "c", nombre: "Pasteles", slug: "pasteles" }],
    [{ categoria_id: "c", nombre: "A", slug: "a", foto: "a.webp", precio_desde: 450 }]);
  assert.equal(p.precioDesde, 450);
});

test("tarjeta: precio solo si tiene valor (sin precio, el HTML no cambia)", () => {
  const con = tarjetaProducto(item(450), img);
  assert.match(con, /<p class="producto-precio">Desde \$450<\/p>/);
  assert.match(con, /data-precio-desde="Desde \$450"/);
  const sin = tarjetaProducto(item(null), img);
  assert.doesNotMatch(sin, /producto-precio|data-precio-desde/);
});

test("página del producto: precio y offers en el JSON-LD solo con valor", () => {
  const con = paginaProducto(item(450), [], img, SITE);
  assert.match(con.contenido, /producto-precio producto-precio-grande">Desde \$450</);
  assert.deepEqual(producto(con.meta.jsonld).offers, { "@type": "Offer", price: "450.00", priceCurrency: "MXN", url: SITE.url + item(450).url });
  const sin = paginaProducto(item(null), [], img, SITE);
  assert.doesNotMatch(sin.contenido, /producto-precio/);
  assert.equal(producto(sin.meta.jsonld).offers, undefined);
});
