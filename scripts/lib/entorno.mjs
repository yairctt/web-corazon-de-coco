// Lectura de .env y selección de proyecto de Supabase (dev | prod) sin imprimir secretos.
import fs from "node:fs";
import path from "node:path";

/** Lee .env (formato CLAVE=valor) sin modificar process.env. Las variables del sistema tienen prioridad. */
export function leerEnv(archivo = path.join(process.cwd(), ".env")) {
  const env = {};
  if (fs.existsSync(archivo)) {
    for (const linea of fs.readFileSync(archivo, "utf8").split(/\r?\n/)) {
      const m = linea.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
    }
  }
  return { ...env, ...Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(SUPABASE|ADMIN|TEST_ADMIN|TURNSTILE|HASH_SALT)/.test(k))) };
}

/**
 * Credenciales del proyecto indicado.
 *  - "dev": proyecto de pruebas (corazon-de-coco-dev)
 *  - "prod": producción
 */
export function proyecto(nombre) {
  const env = leerEnv();
  const p = nombre === "prod"
    ? { url: env.SUPABASE_URL, publishable: env.SUPABASE_PUBLISHABLE_KEY, secret: env.SUPABASE_SECRET_KEY, dbPassword: env.SUPABASE_DB_PASSWORD }
    : nombre === "dev"
      ? { url: env.SUPABASE_DEV_URL, publishable: env.SUPABASE_DEV_PUBLISHABLE_KEY, secret: env.SUPABASE_DEV_SECRET_KEY, dbPassword: env.SUPABASE_DEV_DB_PASSWORD }
      : null;
  if (!p) throw new Error(`Proyecto desconocido "${nombre}" (usa dev o prod)`);
  for (const [k, v] of Object.entries(p)) if (!v) throw new Error(`Falta ${k} del proyecto ${nombre} en .env`);
  const ref = new URL(p.url).hostname.split(".")[0];
  return { nombre, ...p, ref, accessToken: env.SUPABASE_ACCESS_TOKEN, env };
}

/** Devuelve una función que reemplaza cualquier secreto conocido por «***» en un texto. */
export function tapador() {
  const env = leerEnv();
  const secretos = Object.entries(env)
    .filter(([k, v]) => v && v.length >= 6 && /(KEY|PASSWORD|TOKEN|SECRET)/.test(k))
    .map(([, v]) => v)
    .sort((a, b) => b.length - a.length);
  return (texto) => secretos.reduce((t, s) => t.split(s).join("***"), String(texto));
}
