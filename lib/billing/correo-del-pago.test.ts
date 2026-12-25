import { test } from 'node:test';
import assert from 'node:assert/strict';
import { correoParaElPago } from './correo-del-pago.ts';

test('el correo del pago va en minúsculas y sin espacios alrededor', () => {
  assert.equal(correoParaElPago('  Ana.Lopez+yoga@Example.COM '), 'ana.lopez+yoga@example.com');
});

test('un correo que Stripe rechazaría no se manda: el pago no se cae por él', () => {
  for (const mal of ['ana@example', 'ana@example,com', 'ana lopez@example.com', 'ana@example.com.', 'ana@example.com;luis@example.com',
    'notiene', '.ana@example.com', 'ana..l@example.com', 'ana@-example.com', '', null, undefined, `${'a'.repeat(250)}@example.com`]) {
    assert.equal(correoParaElPago(mal), null, String(mal));
  }
});
