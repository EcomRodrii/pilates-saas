import { test } from "node:test";
import assert from "node:assert/strict";
import {
  claveSandbox,
  eventoSandbox,
  parametrosPrueba,
  MARCA_SANDBOX,
} from "./sandbox.ts";
test("la prueba exige una clave test dedicada y nunca acepta la clave de cobros", () => {
  assert.equal(
    claveSandbox({ STRIPE_PAYMENTS_SANDBOX_SECRET_KEY: "sk_live_ficticia" }),
    null,
  );
  assert.equal(
    claveSandbox({
      STRIPE_PAYMENTS_SANDBOX_SECRET_KEY: "sk_test_ficticia",
      STRIPE_SECRET_KEY: "sk_test_ficticia",
    }),
    null,
  );
  assert.equal(
    claveSandbox({
      STRIPE_PAYMENTS_SANDBOX_SECRET_KEY: "sk_test_ficticia_separada",
      STRIPE_SECRET_KEY: "sk_live_ficticia",
    }),
    "sk_test_ficticia_separada",
  );
});
test("solo se ignoran eventos test con la marca de pruebas, nunca eventos live", () => {
  const data = {
    object: { metadata: { tentarePaymentsSandbox: MARCA_SANDBOX } },
  };
  assert.equal(eventoSandbox({ livemode: false, data }), true);
  assert.equal(eventoSandbox({ livemode: true, data }), false);
  assert.equal(
    eventoSandbox({ livemode: false, data: { object: { metadata: {} } } }),
    false,
  );
});
test("ambos casos carecen de referencias capaces de entregar cuotas, bonos o reservas", () => {
  for (const caso of ["aprobado", "rechazado"] as const) {
    const p = parametrosPrueba(caso);
    assert.equal(p.amount, 5900);
    assert.deepEqual(Object.keys(p.metadata), ["tentarePaymentsSandbox"]);
    assert.equal("customer" in p, false);
    assert.equal("receipt_email" in p, false);
  }
  assert.notEqual(
    parametrosPrueba("aprobado").payment_method,
    parametrosPrueba("rechazado").payment_method,
  );
});
