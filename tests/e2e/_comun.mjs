// Utilidades de las pruebas de navegador (Playwright + Chrome instalado en el equipo).
// Las pruebas usan dist/ generado con datos de Supabase DEV (`npm run build` en local) y nunca producción.
import fs from "node:fs";
import path from "node:path";
import { servir, entornoApiDev } from "../../scripts/serve.mjs";

const CHROME_POR_SISTEMA = {
  win32: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  darwin: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  linux: "/usr/bin/google-chrome",
};
export const CHROME = process.env.CHROME_PATH || CHROME_POR_SISTEMA[process.platform];

/** Servidor local de dist/ (igual que en Vercel: cleanUrls y redirecciones fijas). */
export async function startServer(raiz, puerto, opciones = {}) {
  if (opciones.api) Object.assign(process.env, entornoApiDev()); // funciones /api contra Supabase DEV
  return servir(raiz, puerto, opciones);
}

/** Corta si dist/ no se generó con el proyecto dev. */
export function exigirDistDev(raiz, refDev) {
  const html = fs.readFileSync(path.join(raiz, "index.html"), "utf8");
  if (!html.includes(refDev)) throw new Error("dist/ no se generó con Supabase dev: corre `npm run build` en local antes de las pruebas");
}
