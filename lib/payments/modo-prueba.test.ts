import { test } from "node:test";
import assert from "node:assert/strict";
import { clavesPrueba, motivoParaNoActivar, COBROS_RESPETAN_MODO_PRUEBA } from "./modo-prueba.ts";

const BUENAS = {
  STRIPE_SECRET_KEY: "sk_live_real",
  STRIPE_PAYMENTS_SANDBOX_SECRET_KEY: "sk_test_prueba",
  STRIPE_PAYMENTS_SANDBOX_PUBLISHABLE_KEY: "pk_test_prueba",
  STRIPE_PAYMENTS_SANDBOX_WEBHOOK_SECRET: "whsec_prueba",
};

test("las claves de prueba solo valen las tres juntas y todas de prueba", () => {
  assert.ok(clavesPrueba(BUENAS));
  for (const mala of [
    { STRIPE_PAYMENTS_SANDBOX_SECRET_KEY: "sk_live_x" },
    { STRIPE_PAYMENTS_SANDBOX_SECRET_KEY: undefined },
    { STRIPE_PAYMENTS_SANDBOX_PUBLISHABLE_KEY: "pk_live_x" },
    { STRIPE_PAYMENTS_SANDBOX_WEBHOOK_SECRET: undefined },
    { STRIPE_SECRET_KEY: "sk_test_prueba" },
  ]) assert.equal(clavesPrueba({ ...BUENAS, ...mala }), null, JSON.stringify(mala));
});

test("no se activa mientras algún cobro no respete el modo, ni sin claves", () => {
  assert.equal(COBROS_RESPETAN_MODO_PRUEBA, false);
  assert.match(motivoParaNoActivar(clavesPrueba(BUENAS))!, /preparando/);
  assert.match(motivoParaNoActivar(null, true)!, /claves/);
  assert.equal(motivoParaNoActivar(clavesPrueba(BUENAS), true), null);
});
