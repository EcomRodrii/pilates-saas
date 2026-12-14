import { test } from 'node:test';
import assert from 'node:assert/strict';
import { saludoDe } from './saludo.ts';

test('el saludo cambia a las 6, a las 14 y a las 21', () => {
  assert.equal(saludoDe(6, 'Ana'), 'Buenos días, Ana');
  assert.equal(saludoDe(13, 'Ana'), 'Buenos días, Ana');
  assert.equal(saludoDe(14, 'Ana'), 'Buenas tardes, Ana');
  assert.equal(saludoDe(21, 'Ana'), 'Buenas noches, Ana');
  assert.equal(saludoDe(5, ''), 'Buenas noches');
  assert.equal(saludoDe(null, 'Ana'), 'Hola, Ana');
});
