// Verificación de íconos del build (scripts/lib/iconos.mjs): un ícono que no existe en el subset de Font Awesome 4.7
// o que no se puede convertir al sprite (se vería como un espacio vacío) hace fallar el build. Sin red.
import { test } from "node:test";
import assert from "node:assert/strict";
import { crearIconos } from "../scripts/lib/iconos.mjs";

const iconos = crearIconos("src/iconos/fontawesome-webfont.ttf", "src/iconos/font-awesome.min.css");
const problemas = (t) => iconos.revisar(t).map((p) => p.texto);

test("íconos escritos tal cual: sin problemas y con su <svg>", () => {
  const t = `x = p.entrega === "domicilio" ? '<i class="fa fa-truck"></i>' : '<i class="fa fa-shopping-bag"></i>';\n<i class="fa fa-check fa-fw"></i>`;
  assert.deepEqual(problemas(t), []);
  assert.match(iconos.transformar('<i class="fa fa-shopping-bag"></i>', "/s.svg"), /<use href="\/s\.svg#shopping-bag">/);
});
test("clase armada con ${…}: se vería vacío", () => {
  const p = iconos.revisar('const a = 1;\nhtml = `<span><i class="fa ${x ? "fa-truck" : "fa-shopping-bag"}"></i> Recoge</span>`;');
  assert.equal(p.length, 1);
  assert.equal(p[0].linea, 2);
  assert.match(p[0].texto, /no se puede convertir/);
  assert.equal(problemas('<i class="fa fa-${ok ? "envelope" : "times"}"></i>').length, 1);
  assert.equal(problemas(`'<i class="fa ' + nombre + '"></i>'`).length, 1);
});
test("nombre que no existe en Font Awesome 4.7 (de versiones nuevas o con errata)", () => {
  assert.match(problemas('<i class="fa fa-house"></i>')[0], /"fa-house" no existe/);
  assert.match(problemas('<i class="fa fa-whatsap"></i>')[0], /"fa-whatsap" no existe/);
});
test("clases de ícono puestas desde JS", () => {
  assert.equal(problemas('el.className = "fa fa-check";').length, 1);
  assert.equal(problemas('b.classList.add("fa", "fa-spin");').length, 1);
});
test("exigirIconos lanza un error con archivo y línea", () => {
  assert.throws(() => iconos.exigirIconos([{ archivo: "src/x.js", texto: "\n<i class=\"fa fa-house\"></i>" }]), /src\/x\.js:2 .*fa-house/);
});
