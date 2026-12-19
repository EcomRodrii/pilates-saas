import test from 'node:test';
import assert from 'node:assert/strict';
import { telefonoAceptable } from './formato.ts';

test('por defecto el teléfono sigue siendo obligatorio y válido', () => {
  assert.equal(telefonoAceptable('', false), false);
  assert.equal(telefonoAceptable('123', false), false);
  assert.equal(telefonoAceptable('+34 600 000 000', false), true);
});

test('alta mínima: vacío vale; si se escribe, tiene que ser válido', () => {
  assert.equal(telefonoAceptable('', true), true);
  assert.equal(telefonoAceptable('   ', true), true);
  assert.equal(telefonoAceptable('123', true), false);
  assert.equal(telefonoAceptable('600000000', true), true);
});
