// Valida vercel.mjs igual que Vercel antes de desplegar (falla aquí en vez de en el deploy).
//   npm run check:vercel                      (también corre al inicio de `npm run build`)
//   npm run check:vercel -- --actualizar-esquema   (descarga el esquema oficial más reciente)
//
// Reproduce el proceso de Vercel (packages/cli/src/util/compile-vercel-config.ts):
//   1. empaqueta vercel.mjs con esbuild (bundle, esm, node20, paquetes externos) en .vercel/;
//   2. lo ejecuta en un proceso hijo con límite de 10 s y recibe la configuración por IPC
//      (export default, si no `config`, si no el módulo completo);
//   3. la valida contra el esquema oficial de vercel.json (https://openapi.vercel.sh/vercel.json).
import fs from "node:fs";
import path from "node:path";
import { fork } from "node:child_process";
import * as esbuild from "esbuild";
import Ajv from "ajv";

const ESQUEMA = path.resolve("scripts", "vercel.schema.json");
const LIMITE_MS = 10_000; // el de Vercel

if (process.argv.includes("--actualizar-esquema")) {
  const r = await fetch("https://openapi.vercel.sh/vercel.json");
  if (!r.ok) throw new Error(`No se pudo descargar el esquema (${r.status})`);
  fs.writeFileSync(ESQUEMA, await r.text());
  console.log("Esquema de vercel.json actualizado.");
}

const errores = [];
// Vercel no acepta dos archivos de configuración
const archivos = ["vercel.json", "vercel.toml", ...["ts", "mts", "js", "mjs", "cjs"].map((e) => `vercel.${e}`)].filter((f) => fs.existsSync(f));
if (archivos.length !== 1) errores.push(`Debe haber un solo archivo de configuración de Vercel; hay: ${archivos.join(", ") || "ninguno"}`);

// 1-2. Empaquetar y ejecutar como Vercel
fs.mkdirSync(".vercel", { recursive: true });
const temporal = path.resolve(".vercel", "check-vercel-temp.mjs");
const cargador = path.resolve(".vercel", "check-vercel-loader.mjs");
let config;
const t0 = Date.now();
try {
  await esbuild.build({ entryPoints: ["vercel.mjs"], bundle: true, platform: "node", format: "esm", outfile: temporal, packages: "external", target: "node20", logLevel: "silent" });
  fs.writeFileSync(cargador, `const m = await import(${JSON.stringify("file://" + temporal.replace(/\\/g, "/"))});
const config = ("default" in m) ? m.default : ("config" in m) ? m.config : m;
process.send(config, () => process.exit(0));
`);
  config = await new Promise((resolver, rechazar) => {
    const hijo = fork(cargador, [], { stdio: ["ignore", "pipe", "pipe", "ipc"] });
    let salida = "";
    hijo.stdout.on("data", (d) => { salida += d; });
    hijo.stderr.on("data", (d) => { salida += d; });
    const t = setTimeout(() => { hijo.kill(); rechazar(new Error(`vercel.mjs tardó más de ${LIMITE_MS / 1000} s (Vercel cancela el despliegue)`)); }, LIMITE_MS);
    hijo.on("message", (m) => { clearTimeout(t); resolver({ config: m, salida }); });
    hijo.on("exit", (c) => { if (c) { clearTimeout(t); rechazar(new Error(`vercel.mjs falló al ejecutarse:\n${salida}`)); } });
  });
} finally {
  fs.rmSync(temporal, { force: true });
  fs.rmSync(cargador, { force: true });
}
const { config: cfg, salida } = config;
const ms = Date.now() - t0;
if (salida.trim()) console.log(salida.trim().split("\n").map((l) => `  ${l}`).join("\n"));

// 3. Esquema oficial
// El esquema oficial dice ser draft-04 pero usa palabras de drafts posteriores (exclusiveMinimum numérico):
// se compila tal cual, sin validar el propio esquema, como hace Vercel.
const esquema = JSON.parse(fs.readFileSync(ESQUEMA, "utf8"));
delete esquema.$schema;
const ajv = new Ajv({ allErrors: true, strict: false, validateSchema: false });
const validar = ajv.compile(esquema);
if (!validar(cfg)) {
  for (const e of validar.errors) errores.push(`${e.instancePath || "(raíz)"} ${e.message}${e.params && e.params.additionalProperty ? `: ${e.params.additionalProperty}` : ""}`);
}

if (errores.length) {
  console.error(`check:vercel: ${errores.length} problema(s) en vercel.mjs:`);
  for (const e of [...new Set(errores)]) console.error(`  - ${e}`);
  process.exit(1);
}
console.log(`check:vercel OK: vercel.mjs cumple el esquema de Vercel (${(cfg.redirects || []).length} redirecciones, ${(cfg.headers || []).length} reglas de cabeceras, ${(cfg.crons || []).length} crons; ${ms} ms).`);
