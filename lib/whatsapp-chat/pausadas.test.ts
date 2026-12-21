import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contactoEnmascarado } from './pausadas.ts';

test('el teléfono sale enmascarado y nunca entero', () => {
  const m = contactoEnmascarado('tel:+34600111222');
  assert.equal(m, '+34 ••• ••• 222');
  assert.ok(!m.includes('600111'));
});
test('un BSUID o un valor raro no enseña nada identificable', () => {
  assert.equal(contactoEnmascarado('bsuid:ABC.123456'), 'Contacto de WhatsApp');
  assert.equal(contactoEnmascarado('tel:+34'), 'Contacto de WhatsApp');
});
