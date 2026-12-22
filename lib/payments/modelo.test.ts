import { test } from "node:test";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import {
  conciliarIngreso,
  transaccionStripe,
  transaccionManual,
  type ReciboPayments,
} from "./modelo.ts";
const recibo = {
  id: "rec_ficticio",
  studio_id: "studio_a",
  socio_id: null,
  concepto: "Cuota",
  importe: 59,
  estado: "COBRADO",
  metodo_cobro: "BIZUM",
  conciliado_por: "manual",
  fecha_cobro: "2026-12-01",
  stripe_payment_intent_id: null,
  importe_devuelto: 0,
} satisfies ReciboPayments;
test("Bizum manual no aporta ni comisión ni neto Stripe", () => {
  const t = transaccionManual(recibo, "Cliente ficticio");
  assert.equal(t.origen, "manual");
  assert.equal(t.importe, 5900);
  assert.equal(t.neto, null);
  assert.equal(t.comision, null);
});
test("no inventa origen manual para una tarjeta antigua sin PI", () =>
  assert.equal(
    transaccionManual(
      { ...recibo, metodo_cobro: "TARJETA", conciliado_por: null },
      "Prueba",
    ).origen,
    "sin-confirmar",
  ));
test("un adeudo devuelto por el banco es impagado, no reembolsado", () =>
  assert.equal(
    transaccionManual({ ...recibo, estado: "DEVUELTO" }, "Prueba").estado,
    "IMPAGADO",
  ));
test("sin balance transaction no estima comisiones", () => {
  const t = transaccionStripe(
    {
      id: "pi_ficticio",
      amount: 5900,
      amount_received: 5900,
      currency: "eur",
      created: 1,
      status: "succeeded",
      latest_charge: null,
    } as Stripe.PaymentIntent,
    null,
    "Prueba",
  );
  assert.equal(t.comision, null);
  assert.equal(t.neto, null);
});
test("una devolución registrada no se presenta como confirmada", () => {
  const t = transaccionStripe(
    {
      id: "pi_ficticio",
      amount: 5900,
      amount_received: 5900,
      currency: "eur",
      created: 1,
      status: "succeeded",
      latest_charge: { amount_refunded: 1000, refunded: false },
    } as Stripe.PaymentIntent,
    null,
    "Prueba",
  );
  assert.equal(t.estado, "refund_recorded");
});
const payout = {
  id: "po_ficticio",
  amount: 8650,
  currency: "eur",
  automatic: true,
  status: "paid",
  arrival_date: 1796774400,
} as Stripe.Payout;
const movimientos = [
  {
    id: "txn_1",
    type: "charge",
    amount: 5900,
    amount_received: 5900,
    fee: 150,
    net: 5750,
    currency: "eur",
    source: null,
  },
  {
    id: "txn_2",
    type: "charge",
    amount: 4000,
    fee: 100,
    net: 3900,
    currency: "eur",
    source: null,
  },
  {
    id: "txn_3",
    type: "refund",
    amount: -1000,
    fee: 0,
    net: -1000,
    currency: "eur",
    source: null,
  },
] as Stripe.BalanceTransaction[];
test("reconcilia dos cobros menos comisiones y una devolución exactos", () => {
  const d = conciliarIngreso(payout, movimientos, true);
  assert.equal(d.conciliado, true);
  assert.equal(d.cobros, 9900);
  assert.equal(d.comisiones, 250);
  assert.equal(d.devoluciones, 1000);
  assert.equal(
    d.cobros - d.comisiones - d.devoluciones + d.ajustes,
    payout.amount,
  );
});
test("nunca reconcilia datos incompletos, monedas diferentes, un euro de diferencia ni payout manual", () => {
  assert.equal(conciliarIngreso(payout, movimientos, false).conciliado, false);
  assert.equal(
    conciliarIngreso({ ...payout, amount: 8750 }, movimientos, true).conciliado,
    false,
  );
  assert.equal(
    conciliarIngreso({ ...payout, automatic: false }, movimientos, true)
      .conciliado,
    false,
  );
  assert.equal(
    conciliarIngreso(
      payout,
      movimientos.map((m) => ({ ...m, currency: "usd" })),
      true,
    ).conciliado,
    false,
  );
});

test("una captura parcial usa el importe cobrado, no el autorizado", () => {
  const t = transaccionStripe(
    {
      id: "pi_parcial",
      amount: 5900,
      amount_received: 3000,
      currency: "eur",
      created: 1,
      status: "succeeded",
      latest_charge: {
        balance_transaction: {
          id: "txn_1",
          amount: 3000,
          currency: "eur",
          fee: 100,
          net: 2900,
          fee_details: [],
          available_on: 1,
        },
      },
    } as unknown as Stripe.PaymentIntent,
    null,
    "Prueba",
  );
  assert.equal(t.importe, 3000);
  assert.equal(t.importe - t.comision!, t.neto);
});
test("no etiqueta en la moneda del cobro unas comisiones de liquidación en otra moneda", () => {
  const t = transaccionStripe(
    {
      id: "pi_divisa",
      amount: 5900,
      amount_received: 5900,
      currency: "usd",
      created: 1,
      status: "succeeded",
      latest_charge: {
        balance_transaction: {
          id: "txn_eur",
          amount: 5300,
          currency: "eur",
          fee: 100,
          net: 5200,
          fee_details: [],
          available_on: 1,
        },
      },
    } as unknown as Stripe.PaymentIntent,
    null,
    "Prueba",
  );
  assert.equal(t.comision, null);
  assert.equal(t.neto, null);
  assert.equal(t.movimientoId, "txn_eur");
});
