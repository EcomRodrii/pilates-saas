import { test } from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";
import { POST } from "../../app/api/payments/sandbox/webhook/route.ts";

const SECRETO = "whsec_de_test";
const aviso = (livemode: boolean, firmadoCon = SECRETO) => {
  const payload = JSON.stringify({ id: "evt_1", object: "event", livemode, type: "payment_intent.succeeded", data: { object: {} } });
  const firma = Stripe.webhooks.generateTestHeaderString({ payload, secret: firmadoCon });
  return new Request("http://x/api", { method: "POST", body: payload, headers: { "stripe-signature": firma } });
};

test("el webhook de prueba solo acepta eventos de prueba con su propio secreto", async () => {
  delete process.env.STRIPE_PAYMENTS_SANDBOX_WEBHOOK_SECRET;
  assert.equal((await POST(aviso(false))).status, 503);
  process.env.STRIPE_PAYMENTS_SANDBOX_WEBHOOK_SECRET = SECRETO;
  assert.equal((await POST(aviso(false))).status, 200);
  assert.equal((await POST(aviso(true))).status, 400);
  assert.equal((await POST(aviso(false, "whsec_otro"))).status, 400);
});
