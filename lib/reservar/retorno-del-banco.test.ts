import test from 'node:test';
import assert from 'node:assert/strict';
import { leerRetornoDelBanco } from './retorno-del-banco.ts';

test('el banco rechazó: se sabe, y la dirección queda sin el secreto del cobro', () => {
  const p = new URLSearchParams('clase=1&tentare_pago=retorno&payment_intent=pi_1&payment_intent_client_secret=pi_1_secret&redirect_status=failed');
  assert.equal(leerRetornoDelBanco(p), 'rechazado');
  assert.equal(p.toString(), 'clase=1');
});

test('cualquier otro resultado no se afirma', () => {
  for (const q of ['tentare_pago=retorno&redirect_status=succeeded', 'tentare_pago=retorno&redirect_status=pending', 'tentare_pago=retorno']) {
    assert.equal(leerRetornoDelBanco(new URLSearchParams(q)), 'sin-saber', q);
  }
});

test('sin el marcador no se toca nada', () => {
  const p = new URLSearchParams('redirect_status=failed');
  assert.equal(leerRetornoDelBanco(p), null);
  assert.equal(p.toString(), 'redirect_status=failed');
});
