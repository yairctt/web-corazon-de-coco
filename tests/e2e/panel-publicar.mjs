// Publicación manual del catálogo y "Precio desde". SOLO contra dev; no escribe en la base:
// /api/publicar y /version.json se simulan, así nunca se publica el sitio real.
//  - Barra "Tienes cambios sin publicar" + "Publicar cambios" (sin publicación automática)
//  - 429 con la espera real y el botón se reactiva; error con "Reintentar"
//  - Vista previa de Vercel (200 { estado: "vista-previa" }): aviso informativo, no error
//  - "Publicando… (1–2 min)" hasta que /version.json cambia; sobrevive a recargar; "Sigue tardando" a los 4 min
//  - Nota del campo "Precio desde" y precio en la tarjeta, el modal y la página del producto
// Uso: node tests/e2e/panel-publicar.mjs <dist>
import { chromium } from "playwright-core";
import { startServer, CHROME, exigirDistDev } from "./_comun.mjs";
import { proyecto } from "../../scripts/lib/entorno.mjs";

const [root = "dist"] = process.argv.slice(2);
const dev = proyecto("dev");
exigirDistDev(root, new URL(dev.url).hostname.split(".")[0]);
let fallos = 0;
const ok = (c, m) => { console.log(`${c ? "  OK  " : "  FALLA"} ${m}`); if (!c) fallos++; };

const srv = await startServer(root, 5350);
const B = `http://127.0.0.1:${srv.puerto}`;
const br = await chromium.launch({ executablePath: CHROME });
const csp = [], errores = [];

// Respuestas simuladas
let version = "v1";
let lecturasVersion = 0;
let respuestaApi = { status: 202, body: { ok: true, id: 1, job: "job_prueba" } };
let llamadasApi = 0;

const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await ctx.route(/google-analytics\.com|analytics\.google\.com|google\.com\/(g|ccm)\/collect|googletagmanager\.com\/(g|td)\//, (r) => r.abort());
await ctx.route(/\/version\.json/, (r) => { lecturasVersion++; r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ version, generadoEn: new Date().toISOString(), commit: null }) }); });
await ctx.route(/\/api\/publicar/, (r) => { llamadasApi++; r.fulfill({ status: respuestaApi.status, contentType: "application/json", body: JSON.stringify(respuestaApi.body) }); });
await ctx.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => console.log(`CSP ${e.violatedDirective} ${e.blockedURI}`)));
const p = await ctx.newPage();
p.on("console", (m) => { if (m.text().startsWith("CSP ")) csp.push(m.text()); });
p.on("pageerror", (e) => errores.push(e.message));

const barra = () => p.locator("#barra-publicar .publicar");
const textoBarra = async () => ((await barra().textContent().catch(() => "")) || "").replace(/\s+/g, " ").trim();
const productoLd = async (pagina) => (await pagina.locator('script[type="application/ld+json"]').allTextContents())
  .map((t) => JSON.parse(t)).flatMap((x) => x["@graph"] || [x]).find((x) => x["@type"] === "Product");
const ponerEstado = (e) => p.evaluate((x) => localStorage.setItem("cdc-panel-publicar", JSON.stringify(x)), e);

try {
  // ---------------------------------------------------------------- Entrar
  await p.goto(`${B}/admin/`);
  await p.fill('input[name="correo"]', dev.env.TEST_ADMIN_EMAIL);
  await p.fill('input[name="contrasena"]', dev.env.TEST_ADMIN_PASSWORD);
  await p.click('#form-entrar button[type="submit"]');
  await p.locator("#rebanadas-hoy").waitFor({ timeout: 20000 });

  // ---------------------------------------------------------------- Sin cambios: no hay barra
  await p.evaluate(() => localStorage.removeItem("cdc-panel-publicar"));
  await p.goto(`${B}/admin/#/catalogo`);
  await p.locator("#lista-productos .lista").waitFor({ timeout: 15000 });
  ok(await barra().count() === 0, "sin cambios pendientes no se muestra la barra");

  // ---------------------------------------------------------------- Cambios pendientes: barra manual (no se publica sola)
  await ponerEstado({ pendiente: true });
  await p.reload();
  await barra().waitFor();
  ok((await textoBarra()).includes("Tienes cambios sin publicar en el catálogo"), "barra: “Tienes cambios sin publicar en el catálogo”");
  ok(await p.locator('#barra-publicar [data-accion="publicar"]', { hasText: "Publicar cambios" }).count() === 1, "botón “Publicar cambios”");
  ok(await p.locator("#barra-publicar").evaluate((el) => getComputedStyle(el).position) === "sticky", "la barra queda fija al desplazarse");
  await p.waitForTimeout(3000);
  ok(llamadasApi === 0, "no se publica sola");

  // ---------------------------------------------------------------- 429: espera real y el botón vuelve
  respuestaApi = { status: 429, body: { error: "Hay una publicación en curso", espera: 3 } };
  await p.click('#barra-publicar [data-accion="publicar"]');
  await barra().filter({ hasText: "espera" }).waitFor();
  const t429 = await textoBarra();
  ok(/Hay una publicación en curso; espera [23] s/.test(t429), `429: “${t429}”`);
  ok(await p.locator('#barra-publicar [data-accion="publicar"]').getAttribute("aria-disabled") === "true", "429: botón apagado mientras espera");
  await p.click('#barra-publicar [data-accion="publicar"]', { force: true });
  ok(llamadasApi === 1, "429: tocar el botón apagado no vuelve a pedir");
  await barra().filter({ hasText: "Tienes cambios sin publicar" }).waitFor({ timeout: 6000 });
  ok(await p.locator('#barra-publicar [data-accion="publicar"]').getAttribute("aria-disabled") === null, "429: el botón se reactiva al terminar la espera");

  // ---------------------------------------------------------------- Error: mensaje claro + Reintentar
  respuestaApi = { status: 502, body: { error: "No se pudo iniciar la publicación" } };
  await p.click('#barra-publicar [data-accion="publicar"]');
  await p.locator("#barra-publicar .publicar.error").waitFor();
  ok((await textoBarra()).includes("No se pudo publicar. Tus cambios están guardados."), "error: mensaje claro");
  ok(await p.locator('#barra-publicar [data-accion="publicar"]', { hasText: "Reintentar" }).count() === 1, "error: botón “Reintentar”");

  // ---------------------------------------------------------------- Vista previa: aviso, no error
  respuestaApi = { status: 200, body: { ok: true, estado: "vista-previa" } };
  await p.click('#barra-publicar [data-accion="publicar"]');
  await barra().filter({ hasText: "vista previa" }).waitFor();
  ok((await textoBarra()) === "En la vista previa no se publica el sitio. Tus cambios están guardados.", `vista previa: “${await textoBarra()}”`);
  ok(await p.locator("#barra-publicar .publicar.error, #barra-publicar [role=alert]").count() === 0, "vista previa: tono informativo (sin estilo de error)");
  ok(await p.locator('#barra-publicar [data-accion="publicar"]').count() === 0, "vista previa: sin botón de reintentar");
  await p.reload();
  await barra().filter({ hasText: "vista previa" }).waitFor({ timeout: 15000 });
  ok(true, "vista previa: el aviso sigue al recargar");
  await ponerEstado({ pendiente: true });
  await p.reload();
  await barra().filter({ hasText: "Tienes cambios sin publicar" }).waitFor({ timeout: 15000 });

  // ---------------------------------------------------------------- 202: Publicando… hasta que cambie /version.json
  respuestaApi = { status: 202, body: { ok: true, id: 2, job: "job_prueba" } };
  version = "v1";
  const lecturasAntes = lecturasVersion;
  await p.click('#barra-publicar [data-accion="publicar"]');
  await p.locator("#barra-publicar .publicar.publicando").waitFor();
  ok((await textoBarra()).includes("Publicando… (1–2 min)"), "202: “Publicando… (1–2 min)”");
  ok(lecturasVersion > lecturasAntes, "lee /version.json antes de publicar");
  const guardado = await p.evaluate(() => JSON.parse(localStorage.getItem("cdc-panel-publicar")));
  ok(guardado.fase === "publicando" && guardado.versionAntes === "v1", "el estado se guarda en el teléfono con la versión anterior");
  await p.waitForTimeout(7500);
  ok((await textoBarra()).includes("Publicando"), "si la versión no cambia, sigue en “Publicando…” (sin “listo” falso)");

  await p.reload();
  await p.locator("#barra-publicar .publicar.publicando").waitFor({ timeout: 15000 });
  ok(true, "al recargar el panel retoma “Publicando…”");

  const l0 = lecturasVersion;
  version = "v2";
  await p.locator("#barra-publicar .publicar.listo").waitFor({ timeout: 15000 });
  ok((await textoBarra()).includes("Publicado en el sitio"), "cuando cambia /version.json: “Publicado en el sitio”");
  ok(lecturasVersion > l0, "consulta /version.json mientras publica");
  ok(llamadasApi === 4, `una llamada a /api/publicar por toque (${llamadasApi})`);

  // ---------------------------------------------------------------- 4 min sin cambio: "Sigue tardando"
  await ponerEstado({ fase: "publicando", desde: Date.now() - 5 * 60_000, versionAntes: "v2", pendiente: false });
  await p.reload();
  await barra().filter({ hasText: "Sigue tardando" }).waitFor({ timeout: 15000 });
  ok((await textoBarra()).includes("Sigue tardando. Revisa en unos minutos."), "a los 4 min sin cambio: “Sigue tardando. Revisa en unos minutos.”");
  ok(!(await textoBarra()).includes("Publicado"), "nunca dice “Publicado” sin que cambie el sitio");
  version = "v3";
  await p.locator("#barra-publicar .publicar.listo").waitFor({ timeout: 45000 });
  ok(true, "si después cambia la versión, pasa a “Publicado en el sitio”");

  // ---------------------------------------------------------------- Nota del campo "Precio desde"
  await p.evaluate(() => localStorage.removeItem("cdc-panel-publicar"));
  await p.goto(`${B}/admin/#/catalogo/producto/nuevo`);
  await p.locator("#form-producto").waitFor();
  ok(await p.getByText("Se muestra en el sitio como «Desde $…». Déjalo vacío para no mostrar precio.").count() === 1, "panel: nota debajo de “Precio desde”");

  // ---------------------------------------------------------------- Sitio: precio en tarjeta, modal y página
  const s = await ctx.newPage();
  s.on("pageerror", (e) => errores.push(e.message));
  await s.goto(`${B}/catalogo`);
  const conPrecio = s.locator(".boutique-product-card[data-precio-desde]").first();
  const sinPrecio = s.locator(".boutique-product-card:not([data-precio-desde])").first();
  if (await conPrecio.count()) {
    const texto = await conPrecio.getAttribute("data-precio-desde");
    ok(/^Desde \$[\d,]+(\.\d\d)?$/.test(texto) && !/\.00$/.test(texto), `tarjeta: “${texto}”`);
    ok((await conPrecio.locator(".producto-precio").textContent()).trim() === texto, "tarjeta: precio debajo del nombre");
    const href = await conPrecio.getAttribute("href");
    await conPrecio.scrollIntoViewIfNeeded();
    await conPrecio.click();
    await s.locator("#modalProducto.show").waitFor();
    ok(await s.locator("#modalPrecio").isVisible() && (await s.locator("#modalPrecio").textContent()) === texto, "modal: muestra el precio");
    await s.keyboard.press("Escape");
    await s.locator("#modalProducto.show").waitFor({ state: "detached" }).catch(() => {});
    await s.waitForTimeout(400);
    await sinPrecio.scrollIntoViewIfNeeded();
    await sinPrecio.click();
    await s.locator("#modalProducto.show").waitFor();
    ok(await s.locator("#modalPrecio").isHidden(), "modal: sin precio no muestra nada");
    await s.goto(B + href);
    ok((await s.locator(".producto-detalle .producto-precio").textContent()).trim() === texto, "página del producto: muestra el precio");
    const prod = await productoLd(s);
    ok(prod.offers && prod.offers.priceCurrency === "MXN" && Number(prod.offers.price) > 0, `JSON-LD: offers ${JSON.stringify(prod.offers)}`);
  } else {
    console.log("  AVISO: ningún producto de dev tiene “Precio desde”; se omite la revisión del precio en el sitio");
  }
  await s.goto(`${B}/catalogo`);
  await s.goto(B + await s.locator(".boutique-product-card:not([data-precio-desde])").first().getAttribute("href"));
  ok(await s.locator(".producto-detalle .producto-precio").count() === 0, "página sin precio: igual que antes (sin precio)");
  ok(!(await productoLd(s)).offers, "JSON-LD sin precio: sin offers");
} catch (e) {
  fallos++;
  console.log("  FALLA (excepción):", e.message.split("\n")[0]);
} finally {
  await br.close();
  srv.close();
}
ok(csp.length === 0, `sin violaciones de CSP${csp.length ? ": " + csp.join(" | ") : ""}`);
ok(errores.length === 0, `sin errores de JS${errores.length ? ": " + errores.join(" | ") : ""}`);
console.log(fallos ? `${fallos} FALLAS` : "TODO OK");
process.exit(fallos ? 1 : 0);
