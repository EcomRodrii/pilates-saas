import { test } from "node:test";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import { leerIngresos } from "./lectura.ts";
test("saldo e ingresos usan siempre la misma cuenta Connect de cada estudio", async () => {
  const consultas: string[] = [];
  const stripe = {
    payouts: {
      list: async (_params: unknown, opciones: { stripeAccount: string }) => {
        consultas.push("payout:" + opciones.stripeAccount);
        return { data: [], has_more: false };
      },
    },
    balance: {
      retrieve: async (
        params: unknown,
        opciones: { stripeAccount: string },
      ) => {
        assert.deepEqual(params, {});
        consultas.push("saldo:" + opciones.stripeAccount);
        return {
          available: [
            {
              amount: opciones.stripeAccount === "acct_a" ? 1000 : 2000,
              currency: "eur",
            },
          ],
          pending: [],
        };
      },
    },
  } as unknown as Stripe;
  const [a, b] = await Promise.all([
    leerIngresos(stripe, "acct_a"),
    leerIngresos(stripe, "acct_b"),
  ]);
  assert.equal(a.disponible[0].importe, 1000);
  assert.equal(b.disponible[0].importe, 2000);
  assert.deepEqual(consultas.sort(), [
    "payout:acct_a",
    "payout:acct_b",
    "saldo:acct_a",
    "saldo:acct_b",
  ]);
});
