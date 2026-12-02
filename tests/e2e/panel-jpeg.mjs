// Simula Safari (sin WebP en canvas): la foto debe subirse como JPEG. Solo dev; limpia lo que sube.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { chromium } from "playwright-core";
import { startServer, CHROME } from "./_comun.mjs";
import { proyecto } from "../../scripts/lib/entorno.mjs";
import sharp from "sharp";
import { createClient } from "@supabase/supabase-js";
const dev = proyecto("dev");
if (!/jphqquazgszfofqcenjx/.test(dev.url)) throw new Error("solo dev");
const servicio = createClient(dev.url, dev.secret, { auth: { persistSession: false } });
const foto = path.join(os.tmpdir(), "prueba-panel-jpeg.jpg");
await sharp({ create: { width: 1200, height: 2000, channels: 3, background: "#e8c4b0" } }).jpeg().toFile(foto);
const srv = await startServer(process.argv[2] || "dist", 5301);
const br = await chromium.launch({ executablePath: CHROME });
const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await ctx.addInitScript(() => {
  const orig = HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob = function (cb, tipo, q) { return orig.call(this, cb, tipo === "image/webp" ? "image/png" : tipo, q); };
});
const p = await ctx.newPage();
let ruta = "";
try {
  await p.goto("http://127.0.0.1:5301/admin/");
  await p.fill('input[name="correo"]', dev.env.TEST_ADMIN_EMAIL);
  await p.fill('input[name="contrasena"]', dev.env.TEST_ADMIN_PASSWORD);
  await p.click('#form-entrar button[type="submit"]');
  await p.locator("#rebanadas-hoy").waitFor();
  await p.goto("http://127.0.0.1:5301/admin/#/rebanadas/nueva");
  await p.fill('[name="nombre"]', "PRUEBA-PANEL-jpeg");
  const [ch] = await Promise.all([p.waitForEvent("filechooser"), p.click('[data-accion="elegir-foto"]')]);
  await ch.setFiles(foto);
  await p.click('.recorte [data-r="listo"]');
  await p.locator(".toast", { hasText: "Foto lista" }).waitFor({ timeout: 15000 });
  ruta = await p.inputValue('#form-rebanada input[name="foto"]');
  const res = await fetch(`${dev.url}/storage/v1/object/public/fotos/${ruta}`);
  const m = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
  const ok = /\.jpg$/.test(ruta) && res.headers.get("content-type") === "image/jpeg" && m.width === m.height && m.width === 1200;
  console.log(ok ? `TODO OK: ${ruta} (${m.format} ${m.width}x${m.height})` : `FALLA: ${ruta} ${res.headers.get("content-type")} ${m.width}x${m.height}`);
} catch (e) { console.log("FALLA:", e.message.split("\n")[0]); }
finally {
  if (ruta) await servicio.storage.from("fotos").remove([ruta]);
  fs.rmSync(foto, { force: true });
  await br.close(); srv.close();
}
