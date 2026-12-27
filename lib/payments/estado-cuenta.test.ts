import { test } from "node:test";
import assert from "node:assert/strict";
import { estadoDeCuenta } from "./estado-cuenta.ts";

const base = { conectada: true, cobrosActivos: false, faltan: [] as string[], pendienteVerificacion: [] as string[], motivo: null as string | null };

test("conectada no es lo mismo que aceptar pagos", () => {
  assert.equal(estadoDeCuenta({ ...base, conectada: false }, false).accion, "conectar");
  assert.equal(estadoDeCuenta({ ...base, cobrosActivos: true }, false).tono, "ok");
  assert.equal(estadoDeCuenta({ ...base, faltan: ["external_account"], motivo: "requirements.past_due" }, false).accion, "completar");
  assert.match(estadoDeCuenta({ ...base, pendienteVerificacion: ["individual.verification.document"] }, false).titulo, /revisando/);
  assert.equal(estadoDeCuenta({ ...base, motivo: "platform_paused" }, false).accion, "stripe");
  // Rechazada manda aunque Stripe siga pidiendo datos: completarlos no la arregla.
  assert.equal(estadoDeCuenta({ ...base, faltan: ["x"], motivo: "rejected.fraud" }, false).accion, "stripe");
});

test("con el modo de prueba activo no se anuncia que se aceptan pagos", () => {
  const v = estadoDeCuenta({ ...base, cobrosActivos: true }, true);
  assert.equal(v.tono, "aviso");
  assert.doesNotMatch(v.titulo, /Aceptas pagos/);
});
