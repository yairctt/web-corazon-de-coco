// Íconos: sprite SVG con los íconos de Font Awesome 4.7 que usa el sitio.
//
// - Los trazos se extraen de la misma fuente fontawesome-webfont.ttf, así que el dibujo es idéntico,
//   y el sprite solo incluye los íconos referenciados en el código.
// - Para que el layout no cambie ni un píxel, el CSS original de Font Awesome se conserva, pero su
//   @font-face apunta a una "fuente de métricas" de ~1.5 KB (embebida en el CSS) con los mismos
//   códigos, anchos de avance, ascendente y descendente que la original y glifos SIN trazos.
//   El <i class="fa …"> ocupa exactamente la misma caja y línea base que antes; el SVG se dibuja
//   encima en posición absoluta.
import fs from "node:fs";
import * as ot from "opentype.js";

const O = ot.default && ot.default.Font ? ot.default : ot;
// Clases fa-* que son modificadores, no íconos
const MODIFICADORES = new Set(["fa-stack", "fa-stack-1x", "fa-stack-2x", "fa-lg", "fa-2x", "fa-3x", "fa-4x", "fa-5x", "fa-fw", "fa-inverse", "fa-spin", "fa-pulse", "fa-border", "fa-li", "fa-ul"]);

export function crearIconos(ttfPath, faCssPath) {
  const fuente = O.parse(fs.readFileSync(ttfPath).buffer);
  const em = fuente.unitsPerEm; // 1792
  const asc = fuente.ascender; // 1536
  const desc = fuente.descender; // -256
  const faCss = fs.readFileSync(faCssPath, "utf8");

  // nombre -> punto de código, desde el CSS oficial (.fa-heart:before{content:"\f004"})
  const codigos = new Map();
  for (const m of faCss.matchAll(/((?:\.fa-[a-z0-9-]+:before,?)+)\{content:"\\(f[0-9a-f]{3})"\}/g)) {
    for (const n of m[1].matchAll(/\.fa-([a-z0-9-]+):before/g)) codigos.set(n[1], parseInt(m[2], 16));
  }
  const glifo = (n) => fuente.charToGlyph(String.fromCodePoint(codigos.get(n)));

  /** Nombres de ícono usados en un conjunto de textos (HTML/JS). */
  function usados(textos) {
    const s = new Set();
    for (const t of textos) for (const m of t.matchAll(/\bfa-([a-z0-9-]+)/g)) {
      if (!MODIFICADORES.has("fa-" + m[1]) && codigos.has(m[1])) s.add(m[1]);
    }
    return [...s].sort();
  }

  /** Sprite SVG: un <symbol> por ícono con la caja del glifo (y crece hacia abajo, línea base en 0). */
  function sprite(nombres) {
    const simbolos = nombres.map((n) => {
      const g = glifo(n);
      return `<symbol id="${n}" viewBox="0 ${-asc} ${g.advanceWidth} ${em}"><path d="${g.getPath(0, 0, em).toPathData(1)}"/></symbol>`;
    });
    return `<svg xmlns="http://www.w3.org/2000/svg">${simbolos.join("")}</svg>`;
  }

  /** Fuente OpenType con las métricas de Font Awesome y glifos vacíos para los íconos indicados. */
  function fuenteMetricas(nombres) {
    const caja = new O.Path(); // trazo sin área (no se dibuja) que fija yMin/yMax = descendente/ascendente
    caja.moveTo(0, desc); caja.lineTo(0, asc); caja.close();
    const glifos = [
      new O.Glyph({ name: ".notdef", advanceWidth: em, path: new O.Path() }),
      new O.Glyph({ name: "caja", unicode: 0xe000, advanceWidth: 0, path: caja }),
      ...nombres.map((n) => new O.Glyph({ name: n, unicode: codigos.get(n), advanceWidth: glifo(n).advanceWidth, path: new O.Path() })),
    ];
    const f = new O.Font({ familyName: "FontAwesome", styleName: "Regular", unitsPerEm: em, ascender: asc, descender: desc, glyphs: glifos });
    // opentype.js escribe la fecha actual en la tabla "head": con el reloj fijo, la fuente (y el hash del CSS)
    // sale igual en cada build y los navegadores conservan el CSS en caché entre publicaciones.
    const FechaReal = globalThis.Date;
    const FIJA = FechaReal.UTC(2026, 0, 1);
    globalThis.Date = class extends FechaReal {
      constructor(...a) { if (a.length) super(...a); else super(FIJA); }
      static now() { return FIJA; }
    };
    try {
      return Buffer.from(f.toArrayBuffer());
    } finally {
      globalThis.Date = FechaReal;
    }
  }

  /** CSS original de Font Awesome con el @font-face cambiado por la fuente de métricas + reglas del SVG. */
  function css(nombres) {
    const datos = fuenteMetricas(nombres).toString("base64");
    const fontFace = `@font-face{font-family:'FontAwesome';src:url(data:font/otf;base64,${datos}) format('opentype');font-weight:normal;font-style:normal;font-display:block}`;
    const sinFontFace = faCss.replace(/@font-face\{[^}]*\}/, fontFace);
    return `${sinFontFace}
.fa:where(:not(.fa-stack-1x,.fa-stack-2x)){position:relative}
.fa>.fa-svg{position:absolute;left:0;top:0;width:100%;height:100%;fill:currentColor;overflow:visible}
`;
  }

  /** Reemplaza <i class="fa fa-x …"></i> vacíos por el mismo <i> con un <svg><use> dentro. */
  function transformar(texto, spriteUrl) {
    return texto.replace(/<i class="([^"]*\bfa\b[^"]*)"([^>]*)>\s*<\/i>/g, (todo, clases, resto) => {
      const nombre = clases.split(/\s+/).filter((c) => c.startsWith("fa-") && !MODIFICADORES.has(c))
        .map((c) => c.slice(3)).find((c) => codigos.has(c));
      if (!nombre) return todo;
      return `<i class="${clases}"${resto} aria-hidden="true"><svg class="fa-svg"><use href="${spriteUrl}#${nombre}"></use></svg></i>`;
    });
  }

  /**
   * Verificación del build: devuelve los problemas de íconos de un texto (HTML/JS), con su línea.
   * - Un nombre fa-… que no existe en Font Awesome 4.7 (p. ej. de FA5/6 o con errata).
   * - Un <i class="fa …"></i> que no se puede convertir al sprite (clase armada con ${…}, sin nombre literal…):
   *   quedaría el espacio del ícono vacío, porque la fuente de métricas no tiene trazos.
   * - Clases de ícono puestas desde JS (className / classList / setAttribute): tampoco pasan por el sprite.
   */
  function revisar(texto) {
    const problemas = [];
    const linea = (i) => texto.slice(0, i).split("\n").length;
    for (const m of texto.matchAll(/\bfa-([a-z0-9]+(?:-[a-z0-9]+)*)\b/g)) {
      const n = m[1];
      if (MODIFICADORES.has("fa-" + n) || n === "svg" || codigos.has(n)) continue;
      problemas.push({ linea: linea(m.index), texto: `el ícono "fa-${n}" no existe en Font Awesome 4.7` });
    }
    // Cada <i …> cuyo atributo class lleva "fa" debe quedar con su <svg> después de transformar()
    for (const m of texto.matchAll(/<i\s+class=(["'`])/g)) {
      const fin = texto.indexOf("</i>", m.index);
      if (fin < 0) continue;
      const etiqueta = texto.slice(m.index, fin + 4);
      const clases = etiqueta.slice(etiqueta.indexOf(m[1]) + 1);
      if (!/^[^>]*?\bfa\b/.test(clases.split(m[1])[0] + (clases.includes("${") ? clases.split(">")[0] : ""))) continue;
      if (!transformar(etiqueta, "#").includes("fa-svg")) {
        problemas.push({ linea: linea(m.index), texto: `ícono que no se puede convertir al sprite: ${etiqueta.slice(0, 90)}${etiqueta.length > 90 ? "…" : ""}` });
      }
    }
    for (const m of texto.matchAll(/(?:className\s*[+]?=|classList\.(?:add|toggle|replace)\(|setAttribute\(\s*["']class["'])[^;\n]*\bfa\b/g)) {
      problemas.push({ linea: linea(m.index), texto: `clase de ícono puesta desde JS (no pasa por el sprite): ${m[0].slice(0, 90)}` });
    }
    return problemas;
  }

  /** Revisa varios archivos ({ archivo, texto }) y lanza un error con la lista si hay problemas. */
  function exigirIconos(archivos) {
    const todos = archivos.flatMap(({ archivo, texto }) => revisar(texto).map((p) => `  ${archivo}:${p.linea}  ${p.texto}`));
    if (todos.length) throw new Error(`Íconos con problemas (se verían vacíos):\n${todos.join("\n")}`);
  }

  return { usados, sprite, css, transformar, revisar, exigirIconos };
}
