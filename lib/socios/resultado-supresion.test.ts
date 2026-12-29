import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resultadoSupresion } from './resultado-supresion.ts';

test('borrada con Stripe sin comprobar: no es un fallo, pero se avisa', () => {
  assert.deepEqual(resultadoSupresion({ completa: false, estado: 'INDETERMINADA', aviso: 'x' }), { error: null, aviso: 'x' });
});
test('completa: sin aviso', () => {
  assert.deepEqual(resultadoSupresion({ completa: true, estado: 'VERIFICADA' }), { error: null });
});
test('algo por terminar, o una respuesta rara: sigue siendo error', () => {
  assert.deepEqual(resultadoSupresion({ completa: false, estado: 'PENDIENTE', aviso: 'x' }), { error: 'x' });
  assert.match(resultadoSupresion(null).error!, /no está completa/);
});
