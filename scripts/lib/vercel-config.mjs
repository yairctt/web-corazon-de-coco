// Lee la configuración de Vercel (vercel.mjs) para las herramientas locales (servidor y revisión de enlaces).
// Solo con las redirecciones fijas: las de Supabase se agregan al desplegar en Vercel.
import path from "node:path";
import { pathToFileURL } from "node:url";

export async function configVercel() {
  const antes = process.env.CDC_SOLO_REDIRECCIONES_FIJAS;
  process.env.CDC_SOLO_REDIRECCIONES_FIJAS = "1";
  try {
    return (await import(pathToFileURL(path.resolve("vercel.mjs")).href)).config;
  } finally {
    if (antes === undefined) delete process.env.CDC_SOLO_REDIRECCIONES_FIJAS; else process.env.CDC_SOLO_REDIRECCIONES_FIJAS = antes;
  }
}
