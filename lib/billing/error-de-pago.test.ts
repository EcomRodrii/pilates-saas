import { test } from 'node:test';
import assert from 'node:assert/strict';
import { desenlaceDeErrorDePago, MENSAJE_PAGO_CERRADO } from './error-de-pago.ts';

test('un intento ya cobrado o cobrándose no se presenta como fallo', () => {
  assert.equal(desenlaceDeErrorDePago('succeeded'), 'pagado');
  assert.equal(desenlaceDeErrorDePago('processing'), 'pagado');
});

test('un intento cancelado no es un problema de la tarjeta', () => {
  assert.equal(desenlaceDeErrorDePago('canceled'), 'cerrado');
  assert.doesNotMatch(MENSAJE_PAGO_CERRADO, /tarjeta/);
});

test('cualquier otro estado, o sin estado, sigue siendo un rechazo', () => {
  for (const e of ['requires_payment_method', 'requires_action', 'requires_confirmation', undefined, null]) {
    assert.equal(desenlaceDeErrorDePago(e), 'rechazado');
  }
});
