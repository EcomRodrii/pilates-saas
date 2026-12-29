import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esPilotoMetodoDePago } from './pilotos.ts';

test('el piloto está encendido en un estudio y apagado en los demás', () => {
  assert.equal(esPilotoMetodoDePago('studio-1'), true);
  for (const otro of ['studio-2', 'studio-10', 'studio-test', '', null, undefined]) assert.equal(esPilotoMetodoDePago(otro), false);
});
