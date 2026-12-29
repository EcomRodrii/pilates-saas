import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esPilotoListasMovil } from './pilotos.ts';

test('las listas móviles se estrenan en un estudio y en ningún otro', () => {
  assert.equal(esPilotoListasMovil('studio-1'), true);
  for (const otro of ['studio-2', 'studio-10', 'studio-test', '', null, undefined]) assert.equal(esPilotoListasMovil(otro), false);
});
