import { test } from "node:test";
import assert from "node:assert/strict";
import { dineroPayments } from "./importes.ts";
const esperado = (n: number, currency: string) =>
  new Intl.NumberFormat("es-ES", { style: "currency", currency }).format(n);
test("59 € y 59 USD llegan como 5900 unidades de Stripe", () => {
  assert.equal(dineroPayments(5900), esperado(59, "EUR"));
  assert.equal(dineroPayments(5900, "usd"), esperado(59, "USD"));
});
test("JPY y MGA no se dividen por cien", () => {
  assert.equal(dineroPayments(5900, "jpy"), esperado(5900, "JPY"));
  assert.equal(dineroPayments(5900, "mga"), esperado(5900, "MGA"));
});
test("las excepciones ISK y UGX de Stripe siguen divididas por cien", () => {
  assert.equal(dineroPayments(500, "isk"), esperado(5, "ISK"));
  assert.equal(dineroPayments(500, "ugx"), esperado(5, "UGX"));
});
test("los importes de payout de HUF y TWD conservan la representación API", () => {
  assert.equal(dineroPayments(1000, "huf"), esperado(10, "HUF"));
  assert.equal(dineroPayments(80000, "twd"), esperado(800, "TWD"));
});
test("cero no se confunde con un valor no confirmado y no se muestra NaN", () => {
  assert.equal(dineroPayments(0), esperado(0, "EUR"));
  assert.equal(dineroPayments(null), "Por confirmar");
  assert.equal(dineroPayments(NaN), "Por confirmar");
});
test("una fracción HUF no desaparece por el redondeo habitual de la moneda", () => {
  assert.equal(
    dineroPayments(1045, "huf"),
    new Intl.NumberFormat("es-ES", {
      style: "currency",
      currency: "HUF",
      maximumFractionDigits: 2,
    }).format(10.45),
  );
});
test("KWD usa las tres posiciones de la API, sin perder el último decimal", () => {
  assert.equal(dineroPayments(5120, "kwd"), esperado(5.12, "KWD"));
});
