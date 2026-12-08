// Pruebas de seguridad (RLS) y de slugs/redirecciones. SIEMPRE contra el proyecto dev.
//   npm run test:db
//
// - Público (clave publishable): lee solo lo publicado; no ve pedidos ni datos privados; no puede escribir.
// - Usuario autenticado que NO es admin: mismo nivel que el público.
// - Admin de pruebas (TEST_ADMIN_*): puede leer y escribir todo.
// Los datos que se crean llevan "[PRUEBA]" y se borran al terminar.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { proyecto } from "../scripts/lib/entorno.mjs";

const dev = proyecto("dev");
const prod = (() => { try { return proyecto("prod"); } catch { return null; } })();
if (prod && new URL(prod.url).host === new URL(dev.url).host) throw new Error("SUPABASE_DEV_URL apunta a producción. Abortando.");

const opciones = { auth: { persistSession: false, autoRefreshToken: false } };
const servicio = createClient(dev.url, dev.secret, opciones);   // solo para preparar y limpiar datos
const publico = createClient(dev.url, dev.publishable, opciones);
let usuarioComun = null; // { client, id }
let admin = null;        // client o null si no se pudo iniciar sesión
const creados = { categorias: [], productos: [], rebanadas: [], promociones: [], pedidos: [], fechas: [] };
let ajustesOriginales = null;
const fecha = (dias) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + dias); return d.toISOString().slice(0, 10); };
const F_PEDIDO_UNO = fecha(40), F_BLOQUEADA = fecha(41), F_LLENA = fecha(42), F_CANCELADOS = fecha(43);

const sinFilas = ({ data, error }) => error !== null || (Array.isArray(data) && data.length === 0);
const insertar = async (tabla, filas) => {
  // defaultToNull: false -> las columnas que una fila no trae usan su valor por defecto (no null)
  const { data, error } = await servicio.from(tabla).insert(filas, { defaultToNull: false }).select();
  if (error) throw new Error(`${tabla}: ${error.message}`);
  return data;
};

before(async () => {
  // Ajustes: guardar y fijar capacidad 2 pedidos por día
  ({ data: ajustesOriginales } = await servicio.from("ajustes").select("*").eq("id", 1).single());
  await servicio.from("ajustes").update({ capacidad_por_dia: 2 }).eq("id", 1);

  const [catVisible, catOculta] = await insertar("categorias", [
    { nombre: "[PRUEBA] Visible", orden: 900 },
    { nombre: "[PRUEBA] Oculta", orden: 901, visible: false },
  ]);
  creados.categorias.push(catVisible.id, catOculta.id);

  const productos = await insertar("productos", [
    { categoria_id: catVisible.id, nombre: "[PRUEBA] Producto visible" },
    { categoria_id: catVisible.id, nombre: "[PRUEBA] Producto oculto", visible: false },
    { categoria_id: catOculta.id, nombre: "[PRUEBA] En categoría oculta" },
  ]);
  creados.productos.push(...productos.map((p) => p.id));

  const rebanadas = await insertar("rebanadas", [
    { nombre: "[PRUEBA] Disponible", precio: 50 },
    { nombre: "[PRUEBA] Fuera del menú", precio: 50, disponible: false },
    { nombre: "[PRUEBA] Sin piezas", precio: 50, stock: 0 },
    { nombre: "[PRUEBA] No publicada", precio: 50, publicada: false },
  ]);
  creados.rebanadas.push(...rebanadas.map((r) => r.id));

  const ahora = Date.now();
  const promos = await insertar("promociones", [
    { titulo: "[PRUEBA] Vigente", inicio: new Date(ahora - 864e5).toISOString(), fin: new Date(ahora + 864e5).toISOString() },
    { titulo: "[PRUEBA] Futura", inicio: new Date(ahora + 864e5).toISOString() },
    { titulo: "[PRUEBA] Vencida", inicio: new Date(ahora - 2 * 864e5).toISOString(), fin: new Date(ahora - 864e5).toISOString() },
    { titulo: "[PRUEBA] Inactiva", activa: false },
  ]);
  creados.promociones.push(...promos.map((p) => p.id));

  const pedidos = await insertar("pedidos", [
    { cliente: "Prueba Ana Secreta", telefono: "2880000000", fecha: F_PEDIDO_UNO },
    { cliente: "Prueba Cliente Uno", fecha: F_LLENA },
    { cliente: "Prueba Cliente Dos", fecha: F_LLENA },
    { cliente: "Prueba Cancelado Uno", fecha: F_CANCELADOS, estado: "cancelado" },
    { cliente: "Prueba Cancelado Dos", fecha: F_CANCELADOS, estado: "cancelado" },
  ]);
  creados.pedidos.push(...pedidos.map((p) => p.id));

  await insertar("fechas_bloqueadas", [{ fecha: F_BLOQUEADA, motivo: "[PRUEBA] Boda de Ana Secreta" }]);
  creados.fechas.push(F_BLOQUEADA);

  // Usuario autenticado que NO es admin (temporal)
  const email = `prueba-noadmin-${crypto.randomUUID().slice(0, 8)}@example.com`;
  const password = crypto.randomBytes(18).toString("base64url");
  const { data: u, error: eu } = await servicio.auth.admin.createUser({ email, password, email_confirm: true });
  if (eu) throw eu;
  const client = createClient(dev.url, dev.publishable, opciones);
  const { error: el } = await client.auth.signInWithPassword({ email, password });
  if (el) throw el;
  usuarioComun = { client, id: u.user.id };

  // Admin de pruebas
  const cliente = createClient(dev.url, dev.publishable, opciones);
  const { error: ea } = await cliente.auth.signInWithPassword({ email: dev.env.TEST_ADMIN_EMAIL, password: dev.env.TEST_ADMIN_PASSWORD });
  if (!ea) admin = cliente;
  else console.warn(`\n  AVISO: no se pudo iniciar sesión con TEST_ADMIN_EMAIL en dev (${ea.message}). Se omiten las pruebas con sesión de admin.\n`);
});

after(async () => {
  await servicio.from("pedidos").delete().in("id", creados.pedidos);
  await servicio.from("fechas_bloqueadas").delete().in("fecha", creados.fechas);
  await servicio.from("promociones").delete().in("id", creados.promociones);
  await servicio.from("rebanadas").delete().in("id", creados.rebanadas);
  await servicio.from("productos").delete().in("id", creados.productos);
  await servicio.from("productos").delete().like("nombre", "[PRUEBA]%");
  await servicio.from("categorias").delete().in("id", creados.categorias);
  await servicio.from("categorias").delete().like("nombre", "[PRUEBA]%");
  await servicio.from("redirecciones").delete().like("origen", "/catalogo/prueba-%");
  await servicio.from("redirecciones").delete().like("destino", "/catalogo/prueba-%");
  if (ajustesOriginales) await servicio.from("ajustes").update({ capacidad_por_dia: ajustesOriginales.capacidad_por_dia }).eq("id", 1);
  if (usuarioComun) await servicio.auth.admin.deleteUser(usuarioComun.id);
});

// =============================================================================
describe("Público (clave publishable)", () => {
  test("lee solo categorías visibles", async () => {
    const { data, error } = await publico.from("categorias").select("nombre").like("nombre", "[PRUEBA]%");
    assert.equal(error, null);
    assert.deepEqual(data.map((c) => c.nombre), ["[PRUEBA] Visible"]);
  });

  test("lee solo productos visibles de categorías visibles", async () => {
    const { data, error } = await publico.from("productos").select("nombre").like("nombre", "[PRUEBA]%");
    assert.equal(error, null);
    assert.deepEqual(data.map((p) => p.nombre), ["[PRUEBA] Producto visible"]);
  });

  test("lee solo las rebanadas del menú de hoy (incluidas las agotadas); no las fuera del menú ni las inactivas", async () => {
    const { data, error } = await publico.from("rebanadas").select("nombre, nivel").like("nombre", "[PRUEBA]%").order("nombre");
    assert.equal(error, null);
    assert.deepEqual(data, [{ nombre: "[PRUEBA] Disponible", nivel: "disponible" }, { nombre: "[PRUEBA] Sin piezas", nivel: "agotado" }]);
  });

  test("con “Ocultar rebanadas agotadas”, las de 0 piezas tampoco se ven", async () => {
    await servicio.from("ajustes").update({ ocultar_rebanadas_agotadas: true }).eq("id", 1);
    try {
      const { data, error } = await publico.from("rebanadas").select("nombre").like("nombre", "[PRUEBA]%");
      assert.equal(error, null);
      assert.deepEqual(data, [{ nombre: "[PRUEBA] Disponible" }]);
      const { data: comoAdmin } = await servicio.from("rebanadas").select("nombre").like("nombre", "[PRUEBA]%");
      assert.equal(comoAdmin.length, 4, "el panel sigue viendo todas");
      // …pero el sitio sí puede saber que hay agotadas (solo un sí/no) para decir "Hoy ya se acabaron"
      const { data: agotadas, error: errorRpc } = await publico.rpc("rebanadas_agotadas_hoy", {}, { get: true });
      assert.equal(errorRpc, null);
      assert.equal(agotadas, true);
    } finally {
      await servicio.from("ajustes").update({ ocultar_rebanadas_agotadas: false }).eq("id", 1);
    }
  });

  test("lee los ajustes (una fila)", async () => {
    const { data, error } = await publico.from("ajustes").select("id, dias_anticipacion");
    assert.equal(error, null);
    assert.equal(data.length, 1);
  });

  test("lee solo las promociones vigentes", async () => {
    const { data, error } = await publico.from("promociones").select("titulo").like("titulo", "[PRUEBA]%");
    assert.equal(error, null);
    assert.deepEqual(data.map((p) => p.titulo), ["[PRUEBA] Vigente"]);
  });

  test("NO puede leer pedidos, fechas bloqueadas, admins ni publicaciones", async () => {
    for (const tabla of ["pedidos", "fechas_bloqueadas", "admins", "publicaciones"]) {
      const res = await publico.from(tabla).select("*").limit(5);
      assert.ok(sinFilas(res), `${tabla} devolvió datos al público`);
    }
  });

  test("NO puede insertar en ninguna tabla", async () => {
    const intentos = {
      categorias: { nombre: "[PRUEBA] Intruso" },
      productos: { categoria_id: creados.categorias[0], nombre: "[PRUEBA] Intruso" },
      rebanadas: { nombre: "[PRUEBA] Intruso", precio: 1 },
      promociones: { titulo: "[PRUEBA] Intruso" },
      pedidos: { cliente: "Prueba Intruso", fecha: fecha(50) },
      fechas_bloqueadas: { fecha: fecha(51) },
      redirecciones: { origen: "/prueba-intruso", destino: "/" },
      publicaciones: { detalle: "[PRUEBA] intruso" },
      admins: { user_id: usuarioComun.id },
    };
    for (const [tabla, fila] of Object.entries(intentos)) {
      const { error } = await publico.from(tabla).insert(fila);
      assert.notEqual(error, null, `el público pudo insertar en ${tabla}`);
    }
    const { count } = await servicio.from("categorias").select("*", { count: "exact", head: true }).eq("nombre", "[PRUEBA] Intruso");
    assert.equal(count, 0);
  });

  test("NO puede actualizar ni borrar", async () => {
    await publico.from("ajustes").update({ aviso_topbar: "[PRUEBA] hackeado" }).eq("id", 1);
    await publico.from("categorias").update({ nombre: "[PRUEBA] Cambiada" }).eq("id", creados.categorias[0]);
    await publico.from("categorias").delete().eq("id", creados.categorias[0]);
    await publico.from("rebanadas").update({ precio: 1 }).eq("id", creados.rebanadas[0]);
    const { data: aj } = await servicio.from("ajustes").select("aviso_topbar").eq("id", 1).single();
    const { data: cat } = await servicio.from("categorias").select("nombre").eq("id", creados.categorias[0]).single();
    const { data: reb } = await servicio.from("rebanadas").select("precio").eq("id", creados.rebanadas[0]).single();
    assert.notEqual(aj.aviso_topbar, "[PRUEBA] hackeado");
    assert.equal(cat.nombre, "[PRUEBA] Visible");
    assert.equal(Number(reb.precio), 50);
  });

  test("NO puede ejecutar funciones internas de redirecciones", async () => {
    const { error } = await publico.rpc("registrar_redireccion", { p_origen: "/x", p_destino: "/y" });
    assert.notEqual(error, null);
  });

  test("RPC fechas_no_disponibles: solo fechas, sin datos personales", async () => {
    const { data, error } = await publico.rpc("fechas_no_disponibles", { desde: fecha(39), hasta: fecha(45) });
    assert.equal(error, null);
    assert.ok(data.every((d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)), "debe devolver solo fechas");
    assert.ok(data.includes(F_BLOQUEADA), "incluye la fecha bloqueada");
    assert.ok(data.includes(F_LLENA), "incluye el día que alcanzó la capacidad");
    assert.ok(!data.includes(F_CANCELADOS), "los pedidos cancelados no cuentan");
    assert.ok(!data.includes(F_PEDIDO_UNO), "un día con menos pedidos que la capacidad sigue disponible");
    assert.ok(!/Ana|Boda|2880000000/.test(JSON.stringify(data)));
  });

  test("RPC fechas_no_disponibles limita el rango a 180 días", async () => {
    const { data, error } = await publico.rpc("fechas_no_disponibles", { desde: fecha(0), hasta: fecha(2000) });
    assert.equal(error, null);
    assert.ok(data.every((d) => d <= fecha(181)));
  });
});

// =============================================================================
describe("Usuario con sesión que NO es admin", () => {
  test("es_admin() es falso", async () => {
    const { data } = await usuarioComun.client.rpc("es_admin");
    assert.equal(data, false);
  });

  test("NO puede leer pedidos ni fechas bloqueadas", async () => {
    for (const tabla of ["pedidos", "fechas_bloqueadas", "publicaciones"]) {
      assert.ok(sinFilas(await usuarioComun.client.from(tabla).select("*").limit(5)), `${tabla} devolvió datos`);
    }
  });

  test("NO ve productos ocultos", async () => {
    const { data } = await usuarioComun.client.from("productos").select("nombre").like("nombre", "[PRUEBA]%");
    assert.deepEqual(data.map((p) => p.nombre), ["[PRUEBA] Producto visible"]);
  });

  test("NO puede escribir ni darse de alta como admin", async () => {
    assert.notEqual((await usuarioComun.client.from("productos").insert({ categoria_id: creados.categorias[0], nombre: "[PRUEBA] Intruso" })).error, null);
    assert.notEqual((await usuarioComun.client.from("pedidos").insert({ cliente: "Prueba Intruso", fecha: fecha(50) })).error, null);
    assert.notEqual((await usuarioComun.client.from("admins").insert({ user_id: usuarioComun.id })).error, null);
    await usuarioComun.client.from("ajustes").update({ aviso_topbar: "[PRUEBA] hackeado" }).eq("id", 1);
    const { data: aj } = await servicio.from("ajustes").select("aviso_topbar").eq("id", 1).single();
    assert.notEqual(aj.aviso_topbar, "[PRUEBA] hackeado");
  });
});

// =============================================================================
describe("Admin de pruebas", () => {
  test("es_admin() es verdadero y ve pedidos y productos ocultos", async (t) => {
    if (!admin) return t.skip("sin sesión de admin de pruebas");
    assert.equal((await admin.rpc("es_admin")).data, true);
    const { data: pedidos } = await admin.from("pedidos").select("cliente").in("id", creados.pedidos);
    assert.equal(pedidos.length, creados.pedidos.length);
    const { data: prods } = await admin.from("productos").select("nombre").like("nombre", "[PRUEBA]%");
    assert.equal(prods.length, 3);
  });

  test("crea, edita y borra un pedido", async (t) => {
    if (!admin) return t.skip("sin sesión de admin de pruebas");
    const { data: p, error } = await admin.from("pedidos").insert({ cliente: "Prueba Desde Admin", fecha: fecha(60) }).select().single();
    assert.equal(error, null);
    assert.equal((await admin.from("pedidos").update({ estado: "confirmado" }).eq("id", p.id)).error, null);
    assert.equal((await admin.from("pedidos").delete().eq("id", p.id)).error, null);
  });

  test("actualiza los ajustes", async (t) => {
    if (!admin) return t.skip("sin sesión de admin de pruebas");
    const { data: antes } = await admin.from("ajustes").select("zona_entrega").eq("id", 1).single();
    assert.equal((await admin.from("ajustes").update({ zona_entrega: "[PRUEBA] zona" }).eq("id", 1)).error, null);
    await admin.from("ajustes").update({ zona_entrega: antes.zona_entrega }).eq("id", 1);
  });
});

// =============================================================================
describe("Slugs y redirecciones automáticas", () => {
  const db = () => admin || servicio;
  const redir = async (origen) => (await servicio.from("redirecciones").select("destino, permanente").eq("origen", origen).maybeSingle()).data;
  const catSlug = "prueba-visible";

  test("el slug se genera del nombre, es único y no cambia al renombrar", async () => {
    const [a] = await insertar("productos", [{ categoria_id: creados.categorias[0], nombre: "[PRUEBA] Pastel Ñandú & Co" }]);
    const [b] = await insertar("productos", [{ categoria_id: creados.categorias[0], nombre: "[PRUEBA] Pastel Ñandú & Co" }]);
    creados.productos.push(a.id, b.id);
    assert.equal(a.slug, "prueba-pastel-nandu-y-co");
    assert.equal(b.slug, "prueba-pastel-nandu-y-co-2");
    const { data: c } = await db().from("productos").update({ nombre: "[PRUEBA] Otro nombre" }).eq("id", a.id).select().single();
    assert.equal(c.slug, "prueba-pastel-nandu-y-co");
  });

  test("cambiar el slug a mano crea una redirección 308 sin cadenas", async () => {
    const [p] = await insertar("productos", [{ categoria_id: creados.categorias[0], nombre: "[PRUEBA] Slug uno" }]);
    creados.productos.push(p.id);
    await db().from("productos").update({ slug: "prueba-slug-dos" }).eq("id", p.id);
    assert.deepEqual(await redir(`/catalogo/${catSlug}/prueba-slug-uno`), { destino: `/catalogo/${catSlug}/prueba-slug-dos`, permanente: true });
    await db().from("productos").update({ slug: "prueba-slug-tres" }).eq("id", p.id);
    assert.equal((await redir(`/catalogo/${catSlug}/prueba-slug-uno`)).destino, `/catalogo/${catSlug}/prueba-slug-tres`, "la primera URL apunta directo a la última");
    assert.equal((await redir(`/catalogo/${catSlug}/prueba-slug-dos`)).destino, `/catalogo/${catSlug}/prueba-slug-tres`);
  });

  test("ocultar un producto redirige temporalmente a su categoría; mostrarlo lo quita", async () => {
    const [p] = await insertar("productos", [{ categoria_id: creados.categorias[0], nombre: "[PRUEBA] Para ocultar" }]);
    creados.productos.push(p.id);
    const url = `/catalogo/${catSlug}/prueba-para-ocultar`;
    await db().from("productos").update({ visible: false }).eq("id", p.id);
    assert.deepEqual(await redir(url), { destino: `/catalogo/${catSlug}`, permanente: false });
    await db().from("productos").update({ visible: true }).eq("id", p.id);
    assert.equal(await redir(url), null);
  });

  test("borrar un producto redirige su URL a la categoría", async () => {
    const [p] = await insertar("productos", [{ categoria_id: creados.categorias[0], nombre: "[PRUEBA] Para borrar" }]);
    await db().from("productos").delete().eq("id", p.id);
    assert.deepEqual(await redir(`/catalogo/${catSlug}/prueba-para-borrar`), { destino: `/catalogo/${catSlug}`, permanente: true });
  });

  test("crear un producto en una URL que redirigía elimina la redirección", async () => {
    const url = `/catalogo/${catSlug}/prueba-para-borrar`;
    assert.ok(await redir(url));
    const [p] = await insertar("productos", [{ categoria_id: creados.categorias[0], nombre: "[PRUEBA] Para borrar" }]);
    creados.productos.push(p.id);
    assert.equal(await redir(url), null);
  });

  test("cambiar el slug de una categoría redirige la categoría y sus productos", async () => {
    const [cat] = await insertar("categorias", [{ nombre: "[PRUEBA] Renombrable" }]);
    creados.categorias.push(cat.id);
    const [p] = await insertar("productos", [{ categoria_id: cat.id, nombre: "[PRUEBA] Hijo" }]);
    creados.productos.push(p.id);
    await db().from("categorias").update({ slug: "prueba-renombrada" }).eq("id", cat.id);
    assert.equal((await redir("/catalogo/prueba-renombrable")).destino, "/catalogo/prueba-renombrada");
    assert.equal((await redir("/catalogo/prueba-renombrable/prueba-hijo")).destino, "/catalogo/prueba-renombrada/prueba-hijo");
  });
});
