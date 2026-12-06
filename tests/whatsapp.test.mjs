// Número de WhatsApp del negocio (src/js/comun/whatsapp.cjs): el mismo para el sitio, el seguimiento y los correos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { numeroWa, numeroGuardado, enlaceWa, WHATSAPP_RESPALDO } from "../src/js/comun/whatsapp.cjs";

test("10 dígitos: se guarda con 52 y wa.me usa 521", () => {
  assert.equal(numeroGuardado("288 140 9816"), "522881409816");
  assert.equal(numeroWa("2881409816"), "5212881409816");
  assert.equal(numeroWa("522881409816"), "5212881409816");
  assert.equal(numeroWa("5212881409816"), "5212881409816");
  assert.equal(numeroWa("+1 415 555 0100"), "14155550100");
});
test("sin número utilizable: el de respaldo", () => {
  for (const v of [null, undefined, "", "123"]) assert.equal(numeroWa(v), WHATSAPP_RESPALDO);
});
test("enlace con texto codificado", () => {
  assert.equal(enlaceWa("2881409816", "¡Hola!"), "https://wa.me/5212881409816?text=%C2%A1Hola!");
  assert.equal(enlaceWa("2881409816"), "https://wa.me/5212881409816");
});

test("teléfono (tel:) con el mismo número: sin el 1 de WhatsApp", async () => {
  const { enlaceTel, telefonoVisible, telefonoCorto } = await import("../src/js/comun/whatsapp.cjs");
  for (const v of ["2881409816", "522881409816", "5212881409816"]) {
    assert.equal(enlaceTel(v), "tel:+522881409816");
    assert.equal(telefonoVisible(v), "+52 288 140 9816");
    assert.equal(telefonoCorto(v), "288 140 9816");
  }
  assert.equal(enlaceTel("14155550100"), "tel:+14155550100");
});
