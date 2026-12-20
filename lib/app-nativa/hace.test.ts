import test from 'node:test';
import assert from 'node:assert/strict';
import { hace } from './hace.ts';

const ahora = new Date('2026-08-12T10:00:00+02:00');

test('por días del estudio: hoy, ayer y los de esta semana', () => {
  assert.equal(hace('2026-08-12T06:00:00Z', ahora), 'Hoy');
  // 23:30 en Madrid del día 11 es «Ayer», aunque en UTC ya fuera otro día.
  assert.equal(hace('2026-08-11T21:30:00Z', ahora), 'Ayer');
  assert.equal(hace('2026-08-09T10:00:00Z', ahora), 'Hace 3 días');
  assert.equal(hace('2026-08-06T10:00:00Z', ahora), 'Hace 6 días');
});

test('de una semana para atrás, la fecha; con año solo si es otro', () => {
  assert.equal(hace('2026-08-05T10:00:00Z', ahora), '5 ago');
  assert.equal(hace('2025-12-20T10:00:00Z', ahora), '20 dic 2025');
});

test('una fecha futura (reloj desfasado) no dice «Hace -1 días»', () => {
  assert.equal(hace('2026-08-13T10:00:00Z', ahora), 'Hoy');
});
