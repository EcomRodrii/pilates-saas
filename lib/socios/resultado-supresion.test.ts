import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resultadoSupresion } from './resultado-supresion.ts';

test('borrada con algo pendiente y registrado: no es un fallo, pero se avisa', () => {
  for (const estado of ['INDETERMINADA', 'PENDIENTE']) {
    assert.deepEqual(resultadoSupresion({ completa: false, anotado: true, estado, aviso: 'x' }), { error: null, aviso: 'x' });
  }
});
test('completa: sin aviso', () => {
  assert.deepEqual(resultadoSupresion({ completa: true, anotado: true }), { error: null });
});
test('lo pendiente sin registrar, o una respuesta rara: sigue siendo error', () => {
  assert.deepEqual(resultadoSupresion({ completa: false, anotado: false, aviso: 'x' }), { error: 'x' });
  assert.match(resultadoSupresion(null).error!, /no está completa/);
});
