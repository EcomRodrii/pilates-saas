import test from 'node:test';
import assert from 'node:assert/strict';
import { fechaPausa } from './fecha-pausa.ts';

test('quien ya lleva de sobra tiene hasta el primer día de la regla', () => {
  assert.equal(fechaPausa(54, new Date('2026-12-09T10:00:00Z')), '18 de diciembre');
});

test('después, la fecha es la que completa los 30 días', () => {
  assert.equal(fechaPausa(21, new Date('2027-01-10T10:00:00Z')), '19 de enero');
});

test('nunca se anuncia el propio día del aviso', () => {
  assert.equal(fechaPausa(40, new Date('2027-01-10T10:00:00Z')), '11 de enero');
});
