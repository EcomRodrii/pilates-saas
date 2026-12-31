import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXPRES } from './expres-reactivar.ts';

test('Reactivar: la rejilla de Apple Pay y Google Pay es una que Stripe admite', () => {
  const layout: { maxColumns?: number; maxRows?: number; overflow?: string } = EXPRES.layout;
  // docs.stripe.com/js: con `overflow: 'never'` no se puede fijar `maxRows` mayor que 0.
  assert.ok(!(layout.overflow === 'never' && (layout.maxRows ?? 0) > 0));
  assert.deepEqual(layout, { maxColumns: 2, overflow: 'never' });
});

test('Reactivar: solo Apple Pay y Google Pay, los dos siempre', () => {
  assert.deepEqual(EXPRES.paymentMethods, {
    applePay: 'always', googlePay: 'always', link: 'never', amazonPay: 'never', paypal: 'never', klarna: 'never',
  });
});
