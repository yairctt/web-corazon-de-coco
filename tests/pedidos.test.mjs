// Pruebas de pedidos desde la web (esquema, permisos y funciones). SOLO contra el proyecto dev.
// Usan una semana fija de 2027 y le pasan la "hora actual" a las funciones, así no dependen de cuándo corren.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { proyecto } from "../scripts/lib/entorno.mjs";

const dev = proyecto("dev");
const opciones = { auth: { persistSession: false, autoRefreshToken: false } };
const servicio = createClient(dev.url, dev.secret, opciones);
const publico = createClient(dev.url, dev.publishable, opciones);
let admin, comun, comunId;

// Lunes 4 de enero de 2027 (México no tiene horario de verano: UTC-6)
const LUNES = "2027-01-04";
const a = (fechaHora) => new Date(`${fechaHora}-06:00`).toISOString();
const AHORA = a(`${LUNES}T15:00:00`);
const HORARIO = {
  lunes: { abre: "08:00", cierra: "20:00" }, martes: { abre: "08:00", cierra: "20:00" }, miercoles: { abre: "08:00", cierra: "20:00" },
  jueves: { abre: "08:00", cierra: "20:00" }, viernes: { abre: "08:00", cierra: "20:00" }, sabado: null, domingo: { abre: "16:00", cierra: "20:00" },
};
const MARCA = `Prueba ${crypto.randomUUID().slice(0, 6).replace(/\d/g, (d) => "ghijklmnop"[d])}`; // solo letras: es un nombre válido
const sufijo = crypto.randomUUID().slice(0, 6);
let ajustesOriginales, privadosOriginales;
const rebs = {};
let zonaActiva, zonaInactiva;

const huella = () => `prueba-${crypto.randomUUID()}`;
const base = (extra = {}) => ({
  tipo: "rebanadas", nombre: `${MARCA} Ana`, telefono: "288 100 0001", fecha: LUNES, franja: "16:00-18:00",
  entrega: "recoger", aviso_privacidad: true, items: [{ clave: rebs.contada.clave, cantidad: 1 }], ...extra,
});
/** Llama a crear_pedido_web como lo hará /api/pedido. Devuelve { data, error }. */
const crear = (p, { ip = huella(), tel = huella(), ahora = AHORA } = {}) =>
  servicio.rpc("crear_pedido_web", { p, p_ip_hash: ip, p_telefono_hash: tel, p_ahora: ahora });
const motivo = (r) => r.error && r.error.message;
const stock = async (id) => (await servicio.from("rebanadas").select("stock, nivel").eq("id", id).single()).data;

before(async () => {
  ({ data: ajustesOriginales } = await servicio.from("ajustes").select("*").eq("id", 1).single());
  ({ data: privadosOriginales } = await servicio.from("ajustes_privados").select("*").eq("id", 1).single());
  await servicio.from("ajustes").update({
    horario: HORARIO, dias_anticipacion: 3, capacidad_por_dia: null, cerrado: false, cerrado_hasta: null,
    domicilio_activo: true, rebanadas_limite_minutos: 120, anticipo_porcentaje: 50,
  }).eq("id", 1);

  const { data: r } = await servicio.from("rebanadas").insert([
    { nombre: `${MARCA} Contada`, clave: `prueba-contada-${sufijo}`, precio: 50, stock: 5, publicada: true, disponible: true, orden: 900 },
    { nombre: `${MARCA} Libre`, clave: `prueba-libre-${sufijo}`, precio: 40, stock: null, publicada: true, disponible: true, orden: 901 },
    { nombre: `${MARCA} Oculta`, clave: `prueba-oculta-${sufijo}`, precio: 40, publicada: false, orden: 902 },
  ], { defaultToNull: false }).select();
  [rebs.contada, rebs.libre, rebs.oculta] = r;
  const { data: z } = await servicio.from("zonas_entrega").insert([
    { nombre: `${MARCA} Centro`, costo: 30, activa: true }, { nombre: `${MARCA} Lejana`, costo: 80, activa: false },
  ]).select();
  [zonaActiva, zonaInactiva] = z;

  admin = createClient(dev.url, dev.publishable, opciones);
  const s = await admin.auth.signInWithPassword({ email: dev.env.TEST_ADMIN_EMAIL, password: dev.env.TEST_ADMIN_PASSWORD });
  assert.equal(s.error, null, "la cuenta de prueba (admin) debe poder entrar");
  const email = `prueba-noadmin-${sufijo}@example.com`, password = crypto.randomBytes(18).toString("base64url");
  comunId = (await servicio.auth.admin.createUser({ email, password, email_confirm: true })).data.user.id;
  comun = createClient(dev.url, dev.publishable, opciones);
  await comun.auth.signInWithPassword({ email, password });
});

after(async () => {
  await servicio.from("pedidos").delete().like("cliente", `${MARCA}%`);
  await servicio.from("pedidos").delete().eq("cliente", "Cliente anonimizado").like("descripcion", `${MARCA}%`);
  await servicio.from("rebanadas").delete().like("nombre", `${MARCA}%`);
  await servicio.from("zonas_entrega").delete().like("nombre", `${MARCA}%`);
  await servicio.from("fechas_bloqueadas").delete().like("motivo", `${MARCA}%`);
  await servicio.from("intentos_pedido").delete().like("ip_hash", "prueba-%");
  const { id, actualizado_en, ...aj } = ajustesOriginales;
  await servicio.from("ajustes").update(aj).eq("id", 1);
  await servicio.from("ajustes_privados").update({ datos_anticipo: privadosOriginales.datos_anticipo, plantillas_whatsapp: privadosOriginales.plantillas_whatsapp }).eq("id", 1);
  if (comunId) await servicio.auth.admin.deleteUser(comunId);
});

describe("permisos", () => {
  test("el público no puede crear pedidos ni con insert ni con la función", async () => {
    assert.notEqual((await publico.from("pedidos").insert({ cliente: "x", fecha: LUNES })).error, null);
    assert.notEqual(motivo(await publico.rpc("crear_pedido_web", { p: base(), p_ip_hash: "x", p_telefono_hash: "y" })), undefined);
    assert.notEqual((await comun.rpc("crear_pedido_web", { p: base(), p_ip_hash: "x", p_telefono_hash: "y" })).error, null);
    assert.notEqual((await admin.rpc("crear_pedido_web", { p: base(), p_ip_hash: "x", p_telefono_hash: "y" })).error, null, "ni la admin: solo el servidor");
  });
  test("el público ve el nivel de una rebanada pero nunca el número de piezas", async () => {
    const ok = await publico.from("rebanadas").select("clave, nivel, disponible").eq("clave", rebs.contada.clave);
    assert.equal(ok.error, null);
    assert.equal(ok.data[0].nivel, "disponible");
    assert.notEqual((await publico.from("rebanadas").select("stock").limit(1)).error, null);
    assert.notEqual((await publico.from("rebanadas").select("*").limit(1)).error, null, "select=* también falla (incluye stock)");
  });
  test("tablas privadas: el público y una cuenta común no ven nada", async () => {
    for (const t of ["ajustes_privados", "movimientos_inventario", "pedido_items", "suscripciones_push", "intentos_pedido"]) {
      const r = await publico.from(t).select("*").limit(1);
      assert.ok(r.error || r.data.length === 0, `público: ${t}`);
      const c = await comun.from(t).select("*").limit(1);
      assert.ok(c.error || c.data.length === 0, `cuenta común: ${t}`);
    }
  });
  test("zonas: el público solo ve las activas; solo admins escriben", async () => {
    const { data } = await publico.from("zonas_entrega").select("nombre").like("nombre", `${MARCA}%`);
    assert.deepEqual(data.map((z) => z.nombre), [`${MARCA} Centro`]);
    assert.notEqual((await publico.from("zonas_entrega").insert({ nombre: `${MARCA} X` })).error, null);
    const c = await comun.from("zonas_entrega").update({ costo: 1 }).eq("id", zonaActiva.id).select();
    assert.ok(c.error || c.data.length === 0);
  });
  test("el inventario no se cambia con update directo; solo con las funciones de admin", async () => {
    assert.notEqual((await admin.from("rebanadas").update({ stock: 99 }).eq("id", rebs.contada.id)).error, null);
    assert.notEqual((await comun.rpc("ajustar_stock", { p_rebanada: rebs.contada.id, p_delta: 1 })).error, null);
    assert.notEqual((await publico.rpc("fijar_stock", { p_rebanada: rebs.contada.id, p_cantidad: 1 })).error, null);
    assert.equal((await stock(rebs.contada.id)).stock, 5);
  });
});

describe("franjas y fechas", () => {
  test("franjas de 2 h derivadas del horario", async () => {
    assert.deepEqual((await publico.rpc("franjas_del_dia", { p_fecha: LUNES })).data,
      ["08:00-10:00", "10:00-12:00", "12:00-14:00", "14:00-16:00", "16:00-18:00", "18:00-20:00"]);
    assert.deepEqual((await publico.rpc("franjas_del_dia", { p_fecha: "2027-01-10" })).data, ["16:00-18:00", "18:00-20:00"]); // domingo
    assert.deepEqual((await publico.rpc("franjas_del_dia", { p_fecha: "2027-01-09" })).data, []); // sábado cerrado
  });
  test("rebanadas: hoy hasta 2 h antes del cierre y sin franjas ya pasadas; mañana sí; pasado mañana no", async () => {
    const hoy = (await publico.rpc("evaluar_fecha", { p_tipo: "rebanadas", p_fecha: LUNES, p_ahora: AHORA })).data;
    assert.equal(hoy.permitido, true);
    assert.deepEqual(hoy.franjas, ["14:00-16:00", "16:00-18:00", "18:00-20:00"]);
    const tarde = (await publico.rpc("evaluar_fecha", { p_tipo: "rebanadas", p_fecha: LUNES, p_ahora: a(`${LUNES}T18:00:00`) })).data;
    assert.deepEqual(tarde, { permitido: false, motivo: "hora_limite_pasada" });
    assert.equal((await publico.rpc("evaluar_fecha", { p_tipo: "rebanadas", p_fecha: "2027-01-05", p_ahora: AHORA })).data.permitido, true);
    assert.equal((await publico.rpc("evaluar_fecha", { p_tipo: "rebanadas", p_fecha: "2027-01-06", p_ahora: AHORA })).data.motivo, "rebanadas_solo_hoy_o_manana");
  });
  test("pasteles: días de anticipación, día cerrado y fecha bloqueada", async () => {
    const ev = async (f) => (await publico.rpc("evaluar_fecha", { p_tipo: "pastel", p_fecha: f, p_ahora: AHORA })).data;
    assert.equal((await ev("2027-01-06")).motivo, "falta_anticipacion");
    assert.equal((await ev("2027-01-07")).permitido, true);
    assert.equal((await ev("2027-01-09")).motivo, "dia_cerrado");
    await servicio.from("fechas_bloqueadas").insert({ fecha: "2027-01-08", motivo: `${MARCA} vacaciones` });
    assert.equal((await ev("2027-01-08")).motivo, "fecha_bloqueada");
  });
  test("cerrado temporalmente bloquea hasta la fecha de regreso", async () => {
    await servicio.from("ajustes").update({ cerrado: true, cerrado_hasta: "2027-01-12" }).eq("id", 1);
    const ev = async (f) => (await publico.rpc("evaluar_fecha", { p_tipo: "pastel", p_fecha: f, p_ahora: AHORA })).data;
    assert.equal((await ev("2027-01-11")).motivo, "cerrado");
    assert.equal((await ev("2027-01-12")).permitido, true);
    await servicio.from("ajustes").update({ cerrado: false, cerrado_hasta: null }).eq("id", 1);
  });
});

describe("pedidos de rebanadas", () => {
  test("crea el pedido con folio, token y total, y descuenta el inventario", async () => {
    const r = await crear(base({ items: [{ clave: rebs.contada.clave, cantidad: 2 }, { clave: rebs.libre.clave, cantidad: 1 }] }));
    assert.equal(r.error, null, motivo(r));
    assert.match(r.data.folio, /^CC-\d{4,}$/);
    assert.ok(r.data.token.length >= 24);
    assert.equal(Number(r.data.total), 140);
    assert.equal((await stock(rebs.contada.id)).stock, 3);
    const { data: p } = await servicio.from("pedidos").select("estado, origen, tipo, telefono, aviso_privacidad_en, aparta_hasta").eq("id", r.data.id).single();
    assert.deepEqual([p.estado, p.origen, p.tipo, p.telefono], ["nuevo", "web", "rebanadas", "2881000001"]);
    assert.ok(p.aviso_privacidad_en && !p.aparta_hasta);
    const { data: mov } = await servicio.from("movimientos_inventario").select("delta, motivo, stock_resultante").eq("pedido_id", r.data.id);
    assert.deepEqual(mov, [{ delta: -2, motivo: "pedido_web", stock_resultante: 3 }]);
  });
  test("los folios son consecutivos", async () => {
    const x = await crear(base()), y = await crear(base());
    assert.equal(Number(y.data.folio.slice(3)), Number(x.data.folio.slice(3)) + 1);
  });
  test("nivel público: Disponible, ¡Últimas piezas! (≤2) y Agotado", async () => {
    assert.equal((await stock(rebs.contada.id)).nivel, "ultimas"); // quedan 1
    const r = await crear(base({ items: [{ clave: rebs.contada.clave, cantidad: 2 }] }));
    assert.equal(motivo(r), "sin_existencias", "no alcanza");
    assert.equal((await stock(rebs.contada.id)).stock, 1, "un pedido rechazado no deja cambios a medias");
    assert.equal((await crear(base())).error, null);
    assert.equal((await stock(rebs.contada.id)).nivel, "agotado");
    assert.equal(motivo(await crear(base())), "sin_existencias");
  });
  test("cancelar o rechazar devuelve el inventario; reabrir lo vuelve a descontar; borrar no devuelve dos veces", async () => {
    await admin.rpc("fijar_stock", { p_rebanada: rebs.contada.id, p_cantidad: 10 });
    const r = await crear(base({ items: [{ clave: rebs.contada.clave, cantidad: 4 }] }));
    assert.equal((await stock(rebs.contada.id)).stock, 6);
    await servicio.from("pedidos").update({ estado: "rechazado", motivo_rechazo: "prueba" }).eq("id", r.data.id);
    assert.equal((await stock(rebs.contada.id)).stock, 10);
    await servicio.from("pedidos").update({ estado: "confirmado" }).eq("id", r.data.id);
    assert.equal((await stock(rebs.contada.id)).stock, 6);
    await servicio.from("pedidos").update({ estado: "cancelado" }).eq("id", r.data.id);
    assert.equal((await stock(rebs.contada.id)).stock, 10);
    await servicio.from("pedidos").delete().eq("id", r.data.id);
    assert.equal((await stock(rebs.contada.id)).stock, 10, "ya se había devuelto");
    const s = await crear(base({ items: [{ clave: rebs.contada.clave, cantidad: 3 }] }));
    await servicio.from("pedidos").delete().eq("id", s.data.id);
    assert.equal((await stock(rebs.contada.id)).stock, 10, "borrar un pedido activo devuelve sus piezas");
  });
  test("pedido capturado en el panel también descuenta (pedido_panel)", async () => {
    const { data: p } = await admin.from("pedidos").insert({ cliente: `${MARCA} Mostrador`, fecha: LUNES, tipo: "rebanadas" }).select().single();
    assert.equal((await admin.from("pedido_items").insert({ pedido_id: p.id, rebanada_id: rebs.contada.id, nombre: "x", precio: 50, cantidad: 3 })).error, null);
    assert.equal((await stock(rebs.contada.id)).stock, 7);
    const { data: mov } = await servicio.from("movimientos_inventario").select("motivo").eq("pedido_id", p.id);
    assert.deepEqual(mov.map((m) => m.motivo), ["pedido_panel"]);
    assert.notEqual((await admin.from("pedido_items").update({ cantidad: 1 }).eq("pedido_id", p.id)).error, null, "las piezas no se editan; se quitan y se agregan");
  });
  test("botones − / + del panel: venta en tienda no baja de 0; + empieza a llevar inventario", async () => {
    assert.equal((await admin.rpc("ajustar_stock", { p_rebanada: rebs.contada.id, p_delta: -1, p_motivo: "venta_tienda" })).data, 6);
    assert.equal((await admin.rpc("ajustar_stock", { p_rebanada: rebs.contada.id, p_delta: -50, p_motivo: "venta_tienda" })).data, 0);
    assert.equal((await stock(rebs.contada.id)).nivel, "agotado");
    assert.equal((await admin.rpc("ajustar_stock", { p_rebanada: rebs.libre.id, p_delta: -1, p_motivo: "venta_tienda" })).data, null, "sin inventario: no cambia");
    assert.equal((await admin.rpc("ajustar_stock", { p_rebanada: rebs.libre.id, p_delta: 4 })).data, 4);
    assert.equal((await admin.rpc("fijar_stock", { p_rebanada: rebs.libre.id, p_cantidad: null })).data, null);
    assert.equal((await stock(rebs.libre.id)).nivel, "disponible");
  });
  test("validaciones: rebanada oculta, repetida, demasiadas, nombre, teléfono, aviso de privacidad, franja", async () => {
    await admin.rpc("fijar_stock", { p_rebanada: rebs.contada.id, p_cantidad: 50 });
    assert.equal(motivo(await crear(base({ items: [{ clave: rebs.oculta.clave, cantidad: 1 }] }))), "items_invalidos");
    assert.equal(motivo(await crear(base({ items: [{ clave: rebs.contada.clave, cantidad: 1 }, { clave: rebs.contada.clave, cantidad: 1 }] }))), "items_invalidos");
    assert.equal(motivo(await crear(base({ items: [{ clave: rebs.contada.clave, cantidad: 21 }] }))), "items_invalidos");
    assert.equal(motivo(await crear(base({ nombre: "A" }))), "nombre_invalido");
    assert.equal(motivo(await crear(base({ telefono: "12345" }))), "telefono_invalido");
    assert.equal((await crear(base({ telefono: "+52 1 288 100 0002" }))).error, null, "acepta +52 1 y lo guarda en 10 dígitos");
    assert.equal(motivo(await crear(base({ aviso_privacidad: false }))), "falta_aviso_privacidad");
    assert.equal(motivo(await crear(base({ franja: "10:00-12:00" }))), "franja_invalida", "ya pasó");
    assert.equal(motivo(await crear(base({ franja: "16:00-19:00" }))), "franja_invalida");
    assert.equal(motivo(await crear(base({ fecha: LUNES }), { ahora: a(`${LUNES}T18:30:00`) })), "hora_limite_pasada");
  });
  test("una rebanada fuera del menú de hoy no se ve ni se puede pedir aunque tenga piezas", async () => {
    await servicio.from("rebanadas").update({ disponible: false }).eq("id", rebs.contada.id);
    try {
      assert.deepEqual((await publico.from("rebanadas").select("clave").eq("clave", rebs.contada.clave)).data, []);
      assert.equal(motivo(await crear(base({ items: [{ clave: rebs.contada.clave, cantidad: 1 }] }))), "sin_existencias");
    } finally {
      await servicio.from("rebanadas").update({ disponible: true }).eq("id", rebs.contada.id);
    }
    assert.equal((await crear(base({ items: [{ clave: rebs.contada.clave, cantidad: 1 }] }))).error, null, "de vuelta en el menú, se puede pedir");
  });
});

describe("entrega a domicilio", () => {
  test("zona activa con costo; 'mi colonia no está' queda por cotizar; zona inactiva no", async () => {
    const r = await crear(base({ entrega: "domicilio", zona_id: zonaActiva.id, direccion: "Calle 1" }));
    assert.equal(r.error, null, motivo(r));
    assert.equal(Number(r.data.costo_envio), 30);
    assert.equal(Number(r.data.total), 80);
    const s = await crear(base({ entrega: "domicilio", colonia: "Colonia Nueva", direccion: "Calle 2" }));
    assert.equal(s.data.envio_por_cotizar, true);
    assert.equal(motivo(await crear(base({ entrega: "domicilio", zona_id: zonaInactiva.id, direccion: "Calle 3" }))), "zona_invalida");
    assert.equal(motivo(await crear(base({ entrega: "domicilio", zona_id: zonaActiva.id }))), "direccion_invalida");
  });
  test("domicilio apagado o día sin domicilio: solo recoger", async () => {
    await servicio.from("fechas_bloqueadas").insert({ fecha: "2027-01-05", tipo: "sin_domicilio", motivo: `${MARCA} sin moto` });
    const ev = (await publico.rpc("evaluar_fecha", { p_tipo: "rebanadas", p_fecha: "2027-01-05", p_ahora: AHORA })).data;
    assert.deepEqual([ev.permitido, ev.domicilio], [true, false]);
    assert.ok((await publico.rpc("fechas_sin_domicilio", { desde: "2027-01-01", hasta: "2027-01-31" })).data.includes("2027-01-05"));
    assert.equal(motivo(await crear(base({ fecha: "2027-01-05", franja: "08:00-10:00", entrega: "domicilio", zona_id: zonaActiva.id, direccion: "x" }))), "sin_domicilio");
    assert.equal((await crear(base({ fecha: "2027-01-05", franja: "08:00-10:00" }))).error, null, "recoger sí");
    await servicio.from("ajustes").update({ domicilio_activo: false }).eq("id", 1);
    assert.equal(motivo(await crear(base({ entrega: "domicilio", zona_id: zonaActiva.id, direccion: "x" }))), "sin_domicilio");
    await servicio.from("ajustes").update({ domicilio_activo: true }).eq("id", 1);
  });
});

describe("pasteles y capacidad", () => {
  const pastel = (extra = {}) => base({ tipo: "pastel", fecha: "2027-01-07", franja: "10:00-12:00", items: undefined,
    cotizacion: { resumen: `${MARCA} Pastel de fresas para 20`, tamano: "mediano" }, precio_referencia: 650, ...extra });
  test("crea el pastel con apartado de 24 h y precio de referencia; sin cotización no", async () => {
    const r = await crear(pastel());
    assert.equal(r.error, null, motivo(r));
    const { data: p } = await servicio.from("pedidos").select("tipo, aparta_hasta, precio_referencia, total, descripcion").eq("id", r.data.id).single();
    assert.equal(p.tipo, "pastel");
    assert.equal(Date.parse(p.aparta_hasta), Date.parse(AHORA) + 24 * 3600e3);
    assert.equal(Number(p.precio_referencia), 650);
    assert.equal(p.total, null, "el total se confirma por WhatsApp");
    assert.equal(motivo(await crear(pastel({ cotizacion: null }))), "cotizacion_invalida");
    await servicio.from("pedidos").delete().eq("id", r.data.id);
  });
  test("capacidad: solo cuentan pasteles; el apartado vence a las 24 h", async () => {
    await servicio.from("ajustes").update({ capacidad_por_dia: 1 }).eq("id", 1);
    assert.equal((await crear(base({ fecha: "2027-01-05", franja: "10:00-12:00" }))).error, null, "una rebanada para ese día no ocupa capacidad");
    const r = await crear(pastel({ fecha: "2027-01-05" }), { ahora: a("2027-01-01T10:00:00") });
    assert.equal(r.error, null, motivo(r));
    assert.equal(motivo(await crear(pastel({ fecha: "2027-01-05" }), { ahora: a("2027-01-01T12:00:00") })), "dia_lleno");
    const vencido = (await publico.rpc("evaluar_fecha", { p_tipo: "pastel", p_fecha: "2027-01-05", p_ahora: a("2027-01-02T11:00:00") })).data;
    assert.equal(vencido.permitido, true, "pasadas 24 h sin confirmar, el día se libera");
    await servicio.from("pedidos").update({ estado: "esperando_anticipo" }).eq("id", r.data.id);
    assert.equal((await publico.rpc("evaluar_fecha", { p_tipo: "pastel", p_fecha: "2027-01-05", p_ahora: a("2027-01-02T11:00:00") })).data.motivo, "dia_lleno", "confirmado sigue ocupando");
    const nd = (await publico.rpc("fechas_no_disponibles", { desde: "2027-01-01", hasta: "2027-01-31" })).data;
    assert.ok(nd.includes("2027-01-05"), "el cotizador ve el día lleno");
    await servicio.from("pedidos").update({ estado: "rechazado" }).eq("id", r.data.id);
    assert.ok(!(await publico.rpc("fechas_no_disponibles", { desde: "2027-01-01", hasta: "2027-01-31" })).data.includes("2027-01-05"));
    await servicio.from("ajustes").update({ capacidad_por_dia: null }).eq("id", 1);
  });
  test("dos pedidos simultáneos no rebasan la capacidad", async () => {
    await servicio.from("ajustes").update({ capacidad_por_dia: 1 }).eq("id", 1);
    const [x, y] = await Promise.all([crear(pastel({ fecha: "2027-01-14" })), crear(pastel({ fecha: "2027-01-14" }))]);
    assert.equal([x, y].filter((r) => !r.error).length, 1);
    assert.equal(motivo([x, y].find((r) => r.error)), "dia_lleno");
    await servicio.from("ajustes").update({ capacidad_por_dia: null }).eq("id", 1);
  });
});

describe("límites, seguimiento y privacidad", () => {
  test("3 pedidos por hora por conexión y 5 al día por teléfono", async () => {
    await admin.rpc("fijar_stock", { p_rebanada: rebs.contada.id, p_cantidad: 50 });
    const ip = huella();
    for (let i = 0; i < 3; i++) assert.equal((await crear(base(), { ip })).error, null);
    assert.equal(motivo(await crear(base(), { ip })), "limite_conexion");
    assert.equal((await crear(base(), { ip, ahora: a(`${LUNES}T16:05:00`) })).error, null, "una hora después, sí");
    const tel = huella();
    for (let i = 0; i < 5; i++) assert.equal((await crear(base(), { tel })).error, null);
    assert.equal(motivo(await crear(base(), { tel })), "limite_telefono");
  });
  test("seguimiento con el token: estado y resumen, sin teléfono, correo ni dirección", async () => {
    const r = await crear(base({ entrega: "domicilio", zona_id: zonaActiva.id, direccion: "Calle Secreta 123", notas: "tocar fuerte", correo: "ana.secreta@example.com" }));
    const { data } = await publico.rpc("seguimiento_pedido", { p_token: r.data.token });
    assert.equal(data.folio, r.data.folio);
    assert.equal(data.estado, "nuevo");
    assert.equal(data.items[0].cantidad, 1);
    const texto = JSON.stringify(data);
    for (const privado of ["2881000001", "Calle Secreta", "tocar fuerte", "ana.secreta", "telefono", "direccion", "correo"]) assert.ok(!texto.includes(privado), privado);
    const { data: guardado } = await servicio.from("pedidos").select("correo").eq("id", r.data.id).single();
    assert.equal(guardado.correo, "ana.secreta@example.com", "el correo sí se guarda (solo lo ve la dueña)");
    assert.equal((await publico.rpc("seguimiento_pedido", { p_token: "token-que-no-existe-123456" })).data, null);
    assert.equal((await publico.rpc("seguimiento_pedido", { p_token: r.data.token.slice(0, 10) })).data, null);
  });
  test("'pendiente' del panel anterior se guarda como 'nuevo'", async () => {
    const { data, error } = await admin.from("pedidos").insert({ cliente: `${MARCA} Viejo`, fecha: LUNES, estado: "pendiente" }).select("estado, origen, folio").single();
    assert.equal(error, null);
    assert.deepEqual([data.estado, data.origen], ["nuevo", "panel"]);
    assert.match(data.folio, /^CC-\d{4,}$/);
  });
  test("anonimiza los pedidos terminados de hace más de 12 meses", async () => {
    const { data: viejos } = await servicio.from("pedidos").insert([
      { cliente: `${MARCA} Vieja`, telefono: "2880000000", correo: "vieja@example.com", direccion: "Calle X", descripcion: `${MARCA} viejo`, fecha: "2025-11-01", estado: "entregado" },
      { cliente: `${MARCA} Reciente`, telefono: "2880000001", correo: "reciente@example.com", descripcion: `${MARCA} reciente`, fecha: "2026-10-01", estado: "entregado" },
      { cliente: `${MARCA} Pendiente vieja`, telefono: "2880000002", descripcion: `${MARCA} activo`, fecha: "2025-10-01", estado: "confirmado" },
    ]).select("id");
    const n = (await servicio.rpc("anonimizar_pedidos_viejos", { p_ahora: a("2026-12-02T12:00:00") })).data;
    assert.ok(n >= 1);
    const { data } = await servicio.from("pedidos").select("cliente, telefono, correo, direccion, anonimizado_en").in("id", viejos.map((v) => v.id)).order("fecha");
    assert.deepEqual(data.map((d) => d.cliente), [`${MARCA} Pendiente vieja`, "Cliente anonimizado", `${MARCA} Reciente`]);
    assert.equal(data[1].telefono, null);
    assert.equal(data[1].direccion, null);
    assert.equal(data[1].correo, null, "el correo se borra con lo demás");
    assert.equal(data[2].correo, "reciente@example.com", "los recientes lo conservan");
    assert.notEqual((await publico.rpc("anonimizar_pedidos_viejos")).error, null, "el público no la puede llamar");
  });
});
