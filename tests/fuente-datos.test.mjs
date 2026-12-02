// De qué proyecto de Supabase lee el build (sin red). El caso que importa: en Vercel Production
// nunca se usa dev, aunque existan variables *_DEV_* en el entorno.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fuenteDatos } from "../scripts/lib/datos.mjs";
import { SUPABASE_REF } from "../scripts/site.config.mjs";

const PROD = `https://${SUPABASE_REF.produccion}.supabase.co`;
const DEV = `https://${SUPABASE_REF.dev}.supabase.co`;
const vercel = (extra) => ({ VERCEL: "1", SUPABASE_PUBLISHABLE_KEY: "clave-publica", ...extra });

describe("fuenteDatos en Vercel", () => {
  test("Production con SUPABASE_URL de producción usa producción, aunque existan SUPABASE_DEV_*", () => {
    const f = fuenteDatos(vercel({ VERCEL_ENV: "production", SUPABASE_URL: PROD, SUPABASE_DEV_URL: DEV, SUPABASE_DEV_PUBLISHABLE_KEY: "otra" }));
    assert.equal(f.url, PROD);
    assert.equal(f.nombre, "producción");
    assert.equal(f.clave, "clave-publica");
  });
  test("Production con SUPABASE_URL de dev: el build se detiene", () => {
    assert.throws(() => fuenteDatos(vercel({ VERCEL_ENV: "production", SUPABASE_URL: DEV })), /ALTO/);
  });
  test("Production con un proyecto desconocido: el build se detiene", () => {
    assert.throws(() => fuenteDatos(vercel({ VERCEL_ENV: "production", SUPABASE_URL: "https://otro.supabase.co" })), /ALTO/);
  });
  test("Production sin variables: error claro", () => {
    assert.throws(() => fuenteDatos({ VERCEL: "1", VERCEL_ENV: "production" }), /Faltan SUPABASE_URL/);
  });
  test("Preview puede usar dev (así se configuró en Vercel)", () => {
    const f = fuenteDatos(vercel({ VERCEL_ENV: "preview", SUPABASE_URL: DEV }));
    assert.equal(f.nombre, "dev");
  });
  test("en Vercel nunca se leen las variables *_DEV_* ni el .env", () => {
    const f = fuenteDatos(vercel({ VERCEL_ENV: "preview", SUPABASE_URL: PROD, SUPABASE_DEV_URL: DEV }));
    assert.equal(f.url, PROD);
  });
});

describe("funciones /api en Production", () => {
  test("no se conectan si SUPABASE_URL no es el proyecto de producción", () => {
    const require = createRequire(import.meta.url);
    const antes = { ...process.env };
    try {
      Object.assign(process.env, { VERCEL_ENV: "production", SUPABASE_URL: DEV });
      delete require.cache[require.resolve("../api/_lib/supabase.js")];
      const { URL_SB } = require("../api/_lib/supabase.js");
      assert.equal(URL_SB(), "");
      process.env.SUPABASE_URL = PROD;
      assert.equal(URL_SB(), PROD);
      process.env.VERCEL_ENV = "preview";
      process.env.SUPABASE_URL = DEV;
      assert.equal(URL_SB(), DEV, "en Preview sí puede ser dev");
    } finally {
      for (const k of ["VERCEL_ENV", "SUPABASE_URL"]) { if (antes[k] === undefined) delete process.env[k]; else process.env[k] = antes[k]; }
    }
  });
});
