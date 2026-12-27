import { test } from "node:test";
import assert from "node:assert/strict";
import { datosDeCuenta, estadoDeCuenta } from "./estado-cuenta.ts";

const base = { conectada: true, cobrosActivos: false, faltan: [] as string[], pendienteVerificacion: [] as string[], motivo: null as string | null, modoPrueba: false };

test("conectada no es lo mismo que aceptar pagos", () => {
  assert.equal(estadoDeCuenta({ ...base, conectada: false }).accion, "conectar");
  assert.equal(estadoDeCuenta({ ...base, cobrosActivos: true }).tono, "ok");
  assert.equal(estadoDeCuenta({ ...base, faltan: ["external_account"], motivo: "requirements.past_due" }).accion, "completar");
  assert.match(estadoDeCuenta({ ...base, pendienteVerificacion: ["individual.verification.document"] }).titulo, /revisando/);
  assert.equal(estadoDeCuenta({ ...base, motivo: "platform_paused" }).accion, "stripe");
  // Rechazada manda aunque Stripe siga pidiendo datos: completarlos no la arregla.
  assert.equal(estadoDeCuenta({ ...base, faltan: ["x"], motivo: "rejected.fraud" }).accion, "stripe");
});

test("con el modo de prueba activo no se anuncia que se aceptan pagos", () => {
  const v = estadoDeCuenta({ ...base, cobrosActivos: true, modoPrueba: true });
  assert.equal(v.tono, "aviso");
  assert.doesNotMatch(v.titulo, /Aceptas pagos/);
});

test("sin la tarjeta activa no se anuncia que se aceptan pagos", () => {
  for (const card_payments of [undefined, "inactive", "pending"]) {
    const v = estadoDeCuenta({ conectada: true, modoPrueba: false, ...datosDeCuenta({ charges_enabled: true, capabilities: { card_payments } }) });
    assert.doesNotMatch(v.titulo, /Aceptas pagos/);
  }
});

test("lo que sale de la ruta para fuera de Payments no lleva datos de Stripe", () => {
  const v = estadoDeCuenta({ conectada: true, modoPrueba: false, ...datosDeCuenta({
    charges_enabled: false, requirements: { currently_due: ["individual.id_number"], disabled_reason: "requirements.past_due" },
  }) });
  assert.doesNotMatch(JSON.stringify(v), /individual|id_number|past_due/);
});
