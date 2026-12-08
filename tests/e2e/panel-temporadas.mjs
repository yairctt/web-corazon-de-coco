// Panel: temporadas (campos de la categoría) y editor de presentaciones y sabores del producto, a 390 px.
// SOLO contra dev; lo que crea lleva "[PRUEBA]" y se borra al terminar.
// Uso: node tests/e2e/panel-temporadas.mjs <dist> [capturas]
import fs from "node:fs";
import { chromium } from "playwright-core";
import { createClient } from "@supabase/supabase-js";
import { startServer, CHROME, exigirDistDev } from "./_comun.mjs";
import { proyecto } from "../../scripts/lib/entorno.mjs";

const [root = "dist", out] = process.argv.slice(2);
if (out) fs.mkdirSync(out, { recursive: true });
const dev = proyecto("dev");
exigirDistDev(root, new URL(dev.url).hostname.split(".")[0]);
const servicio = createClient(dev.url, dev.secret, { auth: { persistSession: false } });
let fallos = 0;
const ok = (c, m) => { console.log(`${c ? "  OK  " : "  FALLA"} ${m}`); if (!c) fallos++; };

const srv = await startServer(root, 5350);
const B = `http://127.0.0.1:${srv.puerto}`;
const br = await chromium.launch({ executablePath: CHROME });
const csp = [], errores = [];
let cat = null;

try {
  const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.route(/google-analytics\.com|analytics\.google\.com|google\.com\/(g|ccm)\/collect|googletagmanager\.com\/(g|td)\//, (r) => r.abort());
  await ctx.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => console.log(`CSP ${e.violatedDirective} ${e.blockedURI}`)));
  const p = await ctx.newPage();
  p.on("console", (m) => { if (m.text().startsWith("CSP ")) csp.push(m.text()); });
  p.on("pageerror", (e) => errores.push(e.message));
  p.on("dialog", (d) => d.accept());
  await p.goto(`${B}/admin/`);
  await p.fill('input[name="correo"]', dev.env.TEST_ADMIN_EMAIL);
  await p.fill('input[name="contrasena"]', dev.env.TEST_ADMIN_PASSWORD);
  await p.click('#form-entrar button[type="submit"]');
  await p.locator("#rebanadas-hoy").waitFor({ timeout: 20000 });

  // ---------------------------------------------------------------- Nueva temporada
  await p.goto(`${B}/admin/#/catalogo/categorias`);
  await p.click('a[href="#/catalogo/categoria/nueva?temporada=1"]');
  await p.locator("#form-categoria").waitFor();
  ok(await p.isVisible("#campos-temporada"), "«Crear una temporada» abre la categoría con los campos de temporada");
  await p.fill('input[name="nombre"]', "[PRUEBA] Temporada panel");
  await p.fill('input[name="activa_desde"]', "2026-12-20");
  await p.fill('input[name="activa_hasta"]', "2026-12-10");
  await p.click('#form-categoria button[type="submit"]', { force: true });
  ok(await p.locator(".error-campo").filter({ hasText: "después" }).isVisible(), "«Hasta» antes de «Desde» marca error");
  await p.fill('input[name="activa_hasta"]', "2027-01-06");
  await p.fill('textarea[name="texto_inicio"]', "Texto de prueba");
  if (out) await p.screenshot({ path: `${out}/panel-temporada.png`, fullPage: true });
  await p.click('#form-categoria button[type="submit"]');
  await p.waitForURL(/#\/catalogo\/categorias$/);
  ({ data: cat } = await servicio.from("categorias").select("*").eq("nombre", "[PRUEBA] Temporada panel").single());
  ok(cat && cat.temporada && cat.activa_desde === "2026-12-20" && cat.activa_hasta === "2027-01-06" && cat.mostrar_en_inicio && cat.texto_inicio === "Texto de prueba",
    "guarda temporada, fechas, «Mostrar en Inicio» y texto");
  await p.locator(".fila", { hasText: "[PRUEBA] Temporada panel" }).locator(".chip", { hasText: "Temporada" }).waitFor();
  ok(true, "la lista muestra el chip «Temporada» con su estado");

  // ---------------------------------------------------------------- Producto con presentaciones y sabores
  const { data: prod, error } = await servicio.from("productos").insert({ categoria_id: cat.id, nombre: "[PRUEBA] Producto opciones", foto: "productos/prueba.webp", precio_desde: 999 }).select().single();
  if (error) throw error;
  await p.goto(`${B}/admin/#/catalogo/producto/${prod.id}`);
  await p.locator("#form-producto").waitFor();
  const pres = p.locator('[data-editor="presentaciones"]');
  await pres.locator('[data-editor-accion="agregar"]').click();
  await pres.locator('[data-clave="nombre"]').nth(0).fill("Grande");
  await pres.locator('[data-clave="precio"]').nth(0).fill("740");
  await pres.locator('[data-editor-accion="agregar"]').click();
  await pres.locator('[data-clave="nombre"]').nth(1).fill("Chico");
  await pres.locator('[data-clave="precio"]').nth(1).fill("450");
  await pres.locator('[data-editor-accion="subir"]').nth(1).click();
  ok(await pres.locator('[data-clave="nombre"]').nth(0).inputValue() === "Chico", "subir cambia el orden");
  ok(await p.locator('input[name="precio_desde"]').evaluate((el) => el.readOnly), "con presentaciones, «Precio desde» queda de solo lectura");
  const sab = p.locator('[data-editor="sabores"]');
  for (const s of ["Limón", "Queso", "Borrar"]) {
    await sab.locator('[data-editor-accion="agregar"]').click();
    await sab.locator('[data-clave="sabor"]').last().fill(s);
  }
  await sab.locator('[data-editor-accion="quitar"]').nth(2).click();
  if (out) await p.screenshot({ path: `${out}/panel-presentaciones.png`, fullPage: true });
  await p.click('#form-producto button[type="submit"]');
  await p.waitForURL(/#\/catalogo\?cat=/);
  const { data: guardado } = await servicio.from("productos").select("presentaciones, sabores").eq("id", prod.id).single();
  ok(JSON.stringify(guardado.presentaciones) === JSON.stringify([{ nombre: "Chico", precio: 450 }, { nombre: "Grande", precio: 740 }]), "guarda las presentaciones en orden con precio numérico");
  ok(JSON.stringify(guardado.sabores) === JSON.stringify(["Limón", "Queso"]), "guarda los sabores (sin el quitado)");
  ok((await p.textContent(".lista")).includes("desde $450"), "la lista muestra «desde» con la presentación más barata");
} catch (e) {
  fallos++;
  console.log("  FALLA (excepción):", e.message.split("\n")[0]);
} finally {
  const { data } = await servicio.from("categorias").select("id").like("nombre", "[PRUEBA] Temporada panel%");
  const ids = (data || []).map((x) => x.id);
  if (ids.length) {
    await servicio.from("productos").delete().in("categoria_id", ids);
    await servicio.from("categorias").delete().in("id", ids);
  }
  await servicio.from("redirecciones").delete().like("origen", "/catalogo/prueba-temporada-panel%");
  await br.close();
  srv.close();
}
ok(csp.length === 0, `sin violaciones de CSP${csp.length ? ": " + csp.join(" | ") : ""}`);
ok(errores.length === 0, `sin errores de JS${errores.length ? ": " + errores.join(" | ") : ""}`);
console.log(fallos ? `${fallos} FALLAS` : "TODO OK");
process.exit(fallos ? 1 : 0);
