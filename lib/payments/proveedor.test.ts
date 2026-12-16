import { test } from "node:test";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import { proveedorDevoluciones } from "./devolucion-servidor.ts";
import type { SolicitudDevolucion } from "./devolucion.ts";
test("la recuperación de respuesta perdida conserva la clave Stripe, importe, comisión y cuenta", async () => {
  const s = {
    operacionId: "12345678-1234-1234-1234-123456789012",
    reciboId: "rec_a",
    importeCentimos: 1000,
    studioId: "studio_a",
    cuenta: "acct_a",
    pagoId: "pi_a",
    moneda: "eur",
    actorId: "staff_a",
    actorNombre: "Ficticio",
    estado: "preparando",
    refundId: null,
    creadaEn: new Date().toISOString(),
  } satisfies SolicitudDevolucion;
  let creadas = 0,
    perder = true;
  const claves = new Map<string, object>();
  const stripe = {
    paymentIntents: {
      retrieve: async (
        id: string,
        _params: unknown,
        opts: { stripeAccount: string },
      ) => {
        assert.equal(id, s.pagoId);
        assert.equal(opts.stripeAccount, s.cuenta);
        return {
          status: "succeeded",
          currency: "eur",
          application_fee_amount: 20,
          latest_charge: { amount: 5900, amount_refunded: 0 },
        };
      },
    },
    refunds: {
      create: async (
        params: {
          amount: number;
          payment_intent: string;
          refund_application_fee: boolean;
        },
        opts: { stripeAccount: string; idempotencyKey: string },
      ) => {
        assert.equal(params.amount, 1000);
        assert.equal(params.payment_intent, "pi_a");
        assert.equal(params.refund_application_fee, true);
        assert.equal(opts.stripeAccount, "acct_a");
        if (!claves.has(opts.idempotencyKey)) {
          claves.set(opts.idempotencyKey, {
            id: "re_unica",
            status: "succeeded",
          });
          creadas++;
        }
        if (perder) {
          perder = false;
          throw new Error("Respuesta perdida después de Stripe");
        }
        return claves.get(opts.idempotencyKey);
      },
    },
  } as unknown as Stripe;
  const p = proveedorDevoluciones(stripe);
  assert.equal(await p.disponible(s), 5900);
  await assert.rejects(p.crear(s));
  assert.equal((await p.crear(s)).id, "re_unica");
  assert.equal(creadas, 1);
});
