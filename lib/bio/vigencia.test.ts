import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vigente } from './documento.ts';

test('un bloque con fecha se ve ese día entero en Madrid y desaparece al siguiente', () => {
  const b = { hasta: '2027-03-01' };
  assert.equal(vigente(b, new Date('2027-03-01T22:30:00Z')), true);
  assert.equal(vigente(b, new Date('2027-03-01T23:30:00Z')), false);
  assert.equal(vigente({}, new Date('2030-01-01T00:00:00Z')), true);
});
