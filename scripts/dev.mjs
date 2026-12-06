// Desarrollo: build rápido + servidor en http://localhost:3000 + recompila al guardar.
import { spawn } from "node:child_process";
import fs from "node:fs";
import { servir, entornoApiDev } from "./serve.mjs";

const PUERTO = Number(process.env.PORT || 3000);
const VIGILAR = ["src", "data", "public", "images", "productos.json", "scripts"];

// El build usa el entorno original (las variables de /api de abajo no le llegan)
const ENTORNO_BUILD = { ...process.env };
let corriendo = false, pendiente = false;
function build() {
  if (corriendo) { pendiente = true; return null; }
  corriendo = true;
  const p = spawn(process.execPath, ["scripts/build.mjs", "--rapido"], { stdio: "inherit", env: ENTORNO_BUILD });
  p.on("exit", (code) => {
    corriendo = false;
    if (code !== 0) console.error("El build falló; corrige el error y guarda de nuevo.");
    if (pendiente) { pendiente = false; build(); }
  });
  return p;
}

await new Promise((r) => build().on("exit", r));
// Las funciones /api (p. ej. /api/pedido) corren en local contra Supabase DEV
const api = entornoApiDev();
const conApi = Object.values(api).every(Boolean);
if (conApi) Object.assign(process.env, api);
else console.warn("Aviso: faltan variables de dev en .env; las funciones /api no corren en local.");
// "Publicar cambios" del panel en local: /api/publicar reconstruye aquí en lugar de llamar al Deploy Hook.
// Esta función en memoria es la señal (solo la pone dev.mjs); /api/publicar la ignora si corre en Vercel.
// Al terminar, el build escribe /version.json nuevo y el panel pasa a "Publicado en el sitio".
globalThis[Symbol.for("corazondcoco.reconstruirLocal")] = () => {
  const enCola = corriendo;
  if (!enCola) console.log("Publicar (panel) -> recompilando…");
  build();
  return { enCola };
};
const server = await servir("dist", PUERTO, { api: conApi });
console.log(`\nServidor de desarrollo: http://localhost:${server.puerto}  (Ctrl+C para salir)\n`);

let timer;
for (const objetivo of VIGILAR) {
  if (!fs.existsSync(objetivo)) continue;
  fs.watch(objetivo, { recursive: true }, (_, archivo) => {
    if (archivo && /(^|[\\/])(_sin_usar|node_modules)([\\/]|$)/.test(archivo)) return;
    clearTimeout(timer);
    timer = setTimeout(() => { console.log(`Cambio en ${objetivo}/${archivo || ""} -> recompilando…`); build(); }, 150);
  });
}
