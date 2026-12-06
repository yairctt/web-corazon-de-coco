// Pruebas unitarias de las reglas compartidas (src/js/comun/validacion.mjs): casos válidos e inválidos de cada campo.
// No usan la red ni Supabase.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  LIMITES, limpiarTexto, validarNombre, validarTelefono, validarCorreo, filtrarTelefono, validarCantidad, validarFecha, validarFranja,
  validarEntrega, validarDireccion, validarColonia, validarDedicatoria, validarCambios, validarNotas, validarPedido, contador, validarNombreZona, validarNotasPanel,
} from "../src/js/comun/validacion.mjs";

const valido = (r, esperado) => { assert.equal(r.error, null, `debía aceptarse: ${JSON.stringify(r)}`); if (esperado !== undefined) assert.equal(r.valor, esperado); };
const invalido = (r, patron) => { assert.ok(r.error, `debía rechazarse: ${JSON.stringify(r)}`); if (patron) assert.match(r.error, patron); };

describe("limpiarTexto", () => {
  test("recorta, colapsa espacios y quita etiquetas HTML y caracteres de control", () => {
    assert.equal(limpiarTexto("  Hola   mundo  "), "Hola mundo");
    assert.equal(limpiarTexto("Hola\tmundo\n\nadiós"), "Hola mundo adiós");
    assert.equal(limpiarTexto("<b>Ana</b> <script>alert(1)</script>"), "Ana alert(1)");
    assert.equal(limpiarTexto("A\u0000B\u0007C\u202EZ\u200BY"), "A B C Z Y");
    assert.equal(limpiarTexto("   \n\t "), "");
    assert.equal(limpiarTexto(null), "");
    assert.equal(limpiarTexto(42), "");
  });
  test("normaliza acentos escritos en dos partes (NFD → NFC)", () => {
    assert.equal(limpiarTexto("Jose\u0301"), "José");
  });
  test("con { lineas: true } conserva saltos de línea (máximo uno en blanco)", () => {
    assert.equal(limpiarTexto(" a  b \n\n\n\n c ", { lineas: true }), "a b\n\nc");
  });
});

describe("nombre (2–60, letras, espacios, punto, guion, apóstrofo)", () => {
  test("válidos", () => {
    valido(validarNombre("Ana"), "Ana");
    valido(validarNombre("José Ñúñez Peña"));
    valido(validarNombre("María de la O"));
    valido(validarNombre("Ana-Luisa"));
    valido(validarNombre("O'Brien"));
    valido(validarNombre("O\u2019Brien"), "O\u2019Brien"); // apóstrofo del iPhone
    valido(validarNombre("Ma. Fernanda"));
    valido(validarNombre("Zoë Müller"));
    valido(validarNombre("Jo"));
    valido(validarNombre("  María   del   Carmen  "), "María del Carmen");
    valido(validarNombre("a".repeat(60)));
  });
  test("inválidos", () => {
    invalido(validarNombre(""), /Escribe tu nombre/);
    invalido(validarNombre("    "), /Escribe tu nombre/);
    invalido(validarNombre("J"), /al menos 2 letras/);
    invalido(validarNombre(".-"), /al menos 2 letras/);
    invalido(validarNombre("a".repeat(61)), /60/);
    invalido(validarNombre("Juan123"), /solo letras/);
    invalido(validarNombre("Ana 😀"), /solo letras/);
    invalido(validarNombre("Ana@correo"), /solo letras/);
    invalido(validarNombre("Ana; DROP TABLE"), /solo letras/);
    invalido(validarNombre("李小龙"), /solo letras/);
    invalido(validarNombre("Ana×"), /solo letras/);
  });
  test("las etiquetas HTML se quitan antes de validar", () => {
    valido(validarNombre("<b>Ana</b>"), "Ana");
    invalido(validarNombre("<img src=x onerror=alert(1)>"), /Escribe tu nombre/);
  });
  test("mensaje para el panel", () => {
    invalido(validarNombre("", { quien: "cliente" }), /nombre del cliente/);
  });
});

describe("WhatsApp (10 dígitos de México)", () => {
  test("válidos: se normalizan a 10 dígitos", () => {
    for (const t of ["2881234567", "288 123 4567", "288-123-4567", "(288) 123 45 67", "+52 288 123 4567", "+52 1 288 123 4567", "52 2881234567", "288.123.4567"]) {
      valido(validarTelefono(t), "2881234567");
    }
    valido(validarTelefono("5512345678"), "5512345678");
  });
  test("inválidos", () => {
    invalido(validarTelefono(""), /Escribe tu número/);
    invalido(validarTelefono("288123456"), /10 dígitos/);
    invalido(validarTelefono("28812345678"), /10 dígitos/);
    invalido(validarTelefono("+1 288 123 4567"), /10 dígitos/);
    invalido(validarTelefono("288abc4567"), /solo números/);
    invalido(validarTelefono("dos ocho ocho"), /solo números/);
    invalido(validarTelefono("0881234567"), /México/);
    invalido(validarTelefono("1881234567"), /México/);
    invalido(validarTelefono("2881234567;"), /solo números/);
  });
  test("opcional en el panel: vacío es válido, mal escrito no", () => {
    valido(validarTelefono("", { opcional: true }), "");
    invalido(validarTelefono("123", { opcional: true }));
  });
  test("al escribir solo quedan números, espacios, guiones, paréntesis y +", () => {
    assert.equal(filtrarTelefono("+52 (288) abc-123 45 67"), "+52 (288) -123 45 67");
    assert.equal(filtrarTelefono("9".repeat(40)).length, LIMITES.telefonoEscrito);
  });
});

describe("correo (opcional, ≤ 254, minúsculas)", () => {
  test("válidos (se guardan en minúsculas y sin espacios alrededor)", () => {
    valido(validarCorreo(""), "");
    valido(validarCorreo(undefined), "");
    valido(validarCorreo("ana@example.com"), "ana@example.com");
    valido(validarCorreo("  Ana.Lopez@Example.COM "), "ana.lopez@example.com");
    valido(validarCorreo("ana+pasteles@correo.com.mx"));
    valido(validarCorreo("a_b-c%d@sub.dominio-uno.mx"));
    valido(validarCorreo(`${"a".repeat(64)}@example.com`));
  });
  test("inválidos", () => {
    for (const c of ["ana", "ana@", "@example.com", "ana@example", "ana@@example.com", "ana lopez@example.com", "ana@exa mple.com",
      ".ana@example.com", "ana.@example.com", "ana..lopez@example.com", "ana@-example.com", "ana@example-.com", "ana@example.c",
      "ana@example.c0m", "josé@example.com", "ana@ejemplo.com.", "<b>ana@example.com</b>x", "ana@example.com\u0000x", "a,b@example.com",
      `${"a".repeat(65)}@example.com`]) {
      invalido(validarCorreo(c), /correo/);
    }
    invalido(validarCorreo(`${"a".repeat(60)}@${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(60)}.${"e".repeat(20)}.com`), /254/);
  });
  test("obligatorio solo si se pide", () => {
    invalido(validarCorreo("", { opcional: false }), /Escribe tu correo/);
  });
  test("en el pedido: opcional, va después del WhatsApp y se limpia", () => {
    const base = { tipo: "rebanadas", fecha: "2026-12-24", franja: "10:00-12:00", entrega: "recoger", nombre: "Ana", telefono: "2881234567", aviso_privacidad: true, items: [{ clave: "x", cantidad: 1 }] };
    assert.equal(validarPedido(base).datos.correo, undefined);
    assert.equal(validarPedido({ ...base, correo: " Ana@Example.com " }).datos.correo, "ana@example.com");
    assert.deepEqual(Object.keys(validarPedido({ ...base, telefono: "1", correo: "ana@", notas: "x".repeat(301) }).errores), ["telefono", "correo", "notas"]);
  });
});

describe("cantidad (entero de 1 a 20 o lo que haya)", () => {
  test("válidas", () => {
    valido(validarCantidad(1));
    valido(validarCantidad(20));
    valido(validarCantidad(3, { maximo: 3 }));
  });
  test("inválidas", () => {
    invalido(validarCantidad(0), /desde 1/);
    invalido(validarCantidad(-2), /desde 1/);
    invalido(validarCantidad(1.5), /entero/);
    invalido(validarCantidad("3"), /entero/);
    invalido(validarCantidad(NaN));
    invalido(validarCantidad(21), /hasta 20/);
    invalido(validarCantidad(4, { maximo: 3 }), /hasta 3/);
    invalido(validarCantidad(1, { maximo: 0 }), /no nos quedan/);
    invalido(validarCantidad(25, { maximo: 99 }), /hasta 20/);
  });
});

describe("fecha y franja", () => {
  test("fecha: debe existir en el calendario", () => {
    valido(validarFecha("2026-12-24"));
    valido(validarFecha("2028-02-29"));
    invalido(validarFecha("2026-02-30"));
    invalido(validarFecha("2027-02-29"));
    invalido(validarFecha("24/12/2026"));
    invalido(validarFecha("2026-13-01"));
    invalido(validarFecha(""));
    invalido(validarFecha(20261224));
  });
  test("franja: HH:MM-HH:MM con inicio antes del fin", () => {
    valido(validarFranja("10:00-12:00"));
    valido(validarFranja("18:30-20:00"));
    invalido(validarFranja("12:00-10:00"));
    invalido(validarFranja("10:00-10:00"));
    invalido(validarFranja("24:00-25:00"));
    invalido(validarFranja("10-12"));
    invalido(validarFranja(""));
  });
  test("entrega: recoger o domicilio", () => {
    valido(validarEntrega("recoger"));
    valido(validarEntrega("domicilio"));
    invalido(validarEntrega("dron"));
  });
});

describe("dirección (5–200) y colonia (lista u otra de 2–60)", () => {
  test("dirección", () => {
    valido(validarDireccion("Av. Hidalgo 12, junto a la farmacia"));
    valido(validarDireccion("  Calle 5  "), "Calle 5");
    invalido(validarDireccion(""), /Escribe la dirección/);
    invalido(validarDireccion("   "), /Escribe la dirección/);
    invalido(validarDireccion("Av 1"), /completa/);
    invalido(validarDireccion("....."), /completa/);
    invalido(validarDireccion("a".repeat(201)), /200/);
    valido(validarDireccion("", { opcional: true }));
  });
  test("colonia de la lista", () => {
    const r = validarColonia("3f1c2a7e-0b1d-4c2e-9f3a-1b2c3d4e5f60");
    assert.equal(r.error, null);
    assert.equal(r.valor.zona_id, "3f1c2a7e-0b1d-4c2e-9f3a-1b2c3d4e5f60");
  });
  test("\"Mi colonia no está\" + nombre", () => {
    const r = validarColonia("otra", "  Col.  5 de Mayo ");
    assert.equal(r.error, null);
    assert.equal(r.valor.colonia, "Col. 5 de Mayo");
    assert.equal(validarColonia("otra", "").campo, "colonia");
    assert.match(validarColonia("otra", "").error, /nombre de tu colonia/);
    assert.ok(validarColonia("otra", "12").error);
    assert.ok(validarColonia("otra", "Centro 🏠").error);
    assert.ok(validarColonia("otra", "a".repeat(61)).error);
  });
  test("sin elegir o con un valor que no es de la lista", () => {
    assert.equal(validarColonia("", "").campo, "zona_id");
    assert.equal(validarColonia("'; drop table zonas", "").campo, "zona_id");
  });
});

describe("dedicatoria (≤ 40, sin emojis), cambios (≤ 500) y notas (≤ 300)", () => {
  test("dedicatoria válida", () => {
    valido(validarDedicatoria(""));
    valido(validarDedicatoria("¡Feliz Cumpleaños Mariana!"));
    valido(validarDedicatoria("Felices 15, Sofía"));
    valido(validarDedicatoria("Te quiero mamá (y papá) #1"));
    valido(validarDedicatoria("“Para ti” 100% amor"));
    valido(validarDedicatoria("a".repeat(40)));
  });
  test("dedicatoria inválida", () => {
    invalido(validarDedicatoria("a".repeat(41)), /40/);
    invalido(validarDedicatoria("Te amo ❤️"), /sin emojis/);
    invalido(validarDedicatoria("Feliz día 🎂"), /sin emojis/);
    invalido(validarDedicatoria("Ana ★"), /sin emojis/);
    invalido(validarDedicatoria("Ana_x"), /sin emojis/);
  });
  test("cambios", () => {
    valido(validarCambios(""));
    valido(validarCambios("En tonos lila 💜 y con el nombre Valeria"));
    valido(validarCambios("a".repeat(500)));
    invalido(validarCambios("a".repeat(501)), /500/);
    valido(validarCambios("<b>rosa</b>"), "rosa");
  });
  test("notas", () => {
    valido(validarNotas(""));
    valido(validarNotas("Tocar el timbre de la casa azul"));
    valido(validarNotas("a".repeat(300)));
    invalido(validarNotas("a".repeat(301)), /300/);
    valido(validarNotas("   "), "");
  });
  test("contador", () => {
    assert.equal(contador("hola", 40), "4/40");
    assert.equal(contador("", 300), "0/300");
  });
});

describe("validarPedido (formulario completo)", () => {
  const rebanadas = {
    tipo: "rebanadas", fecha: "2026-12-24", franja: "10:00-12:00", entrega: "recoger", nombre: " Ana  López ",
    telefono: "+52 288 123 4567", notas: "", aviso_privacidad: true, items: [{ clave: "tres-leches", cantidad: 2 }],
  };
  test("válido: devuelve los datos limpios", () => {
    const { datos, errores } = validarPedido(rebanadas);
    assert.deepEqual(errores, {});
    assert.equal(datos.nombre, "Ana López");
    assert.equal(datos.telefono, "2881234567");
    assert.equal(datos.notas, undefined);
    assert.deepEqual(datos.items, [{ clave: "tres-leches", cantidad: 2 }]);
  });
  test("varios errores a la vez, en el orden del formulario", () => {
    const { errores } = validarPedido({ ...rebanadas, nombre: "1", telefono: "abc", aviso_privacidad: false, franja: "" });
    assert.deepEqual(Object.keys(errores), ["franja", "nombre", "telefono", "aviso_privacidad"]);
  });
  test("a domicilio pide colonia y dirección", () => {
    const { errores } = validarPedido({ ...rebanadas, entrega: "domicilio", zona_id: "", direccion: "" });
    assert.ok(errores.zona_id && errores.direccion);
    const otra = validarPedido({ ...rebanadas, entrega: "domicilio", zona_id: "otra", colonia: "", direccion: "Calle Morelos 5" });
    assert.deepEqual(Object.keys(otra.errores), ["colonia"]);
  });
  test("cantidades: enteros de 1 a 20, sin repetir rebanada, máximo 20 renglones", () => {
    for (const cantidad of [0, -1, 1.5, 21, "2", null]) {
      assert.ok(validarPedido({ ...rebanadas, items: [{ clave: "x", cantidad }] }).errores.items, `cantidad ${cantidad}`);
    }
    assert.ok(validarPedido({ ...rebanadas, items: [] }).errores.items);
    assert.ok(validarPedido({ ...rebanadas, items: [{ clave: "x", cantidad: 1 }, { clave: "x", cantidad: 1 }] }).errores.items);
    assert.ok(validarPedido({ ...rebanadas, items: Array.from({ length: 21 }, (_, i) => ({ clave: `r${i}`, cantidad: 1 })) }).errores.items);
  });
  test("pastel: dedicatoria y cambios de la cotización", () => {
    const pastel = { ...rebanadas, tipo: "pastel", items: undefined, cotizacion: { resumen: "Pastel", dedicatoria: "Feliz día", cambios: "rosa" } };
    assert.deepEqual(validarPedido(pastel).errores, {});
    assert.ok(validarPedido({ ...pastel, cotizacion: { ...pastel.cotizacion, dedicatoria: "Te amo ❤️" } }).errores.dedicatoria);
    assert.ok(validarPedido({ ...pastel, cotizacion: { ...pastel.cotizacion, cambios: "x".repeat(501) } }).errores.cambios);
    assert.ok(validarPedido({ ...pastel, cotizacion: null }).errores.cotizacion);
    const limpio = validarPedido({ ...pastel, cotizacion: { resumen: " <i>Pastel</i>  grande ", dedicatoria: "" } }).datos.cotizacion;
    assert.equal(limpio.resumen, "Pastel grande");
    assert.equal(limpio.dedicatoria, null);
  });
  test("tipo desconocido", () => {
    assert.ok(validarPedido({ ...rebanadas, tipo: "boda" }).errores.tipo);
  });
});

describe("nombre de zona de entrega (misma regla que la colonia del pedido)", () => {
  test("válidos (se limpian espacios)", () => {
    valido(validarNombreZona("Centro"), "Centro");
    valido(validarNombreZona("  Col.   Benito  Juárez "), "Col. Benito Juárez");
    valido(validarNombreZona("a".repeat(60)));
  });
  test("inválidos", () => {
    invalido(validarNombreZona(""), /Escribe/);
    invalido(validarNombreZona("A"), /al menos 2/);
    invalido(validarNombreZona("a".repeat(61)), /hasta 60/);
  });
});

describe("notas internas del panel (varias líneas, ≤ 1000)", () => {
  test("se limpian conservando saltos de línea", () => {
    valido(validarNotasPanel("<b>Pagó</b> en efectivo\n\n\n\n  Llamar  antes "), "Pagó en efectivo\n\nLlamar antes");
    valido(validarNotasPanel(""), "");
  });
  test("más de 1000 caracteres: error", () => invalido(validarNotasPanel("a".repeat(1001)), /1000/));
});
