import test from 'node:test';
import assert from 'node:assert/strict';
import { billeteValido, firmarBillete, MINUTOS_BILLETE } from './billete-cambio.ts';

const yo = { userId: 'u', email: 'a@x.test', sesionId: 's' };

test('el billete vale solo para esa cuenta, ese email y esa sesión, y caduca', () => {
  const b = firmarBillete(yo, 'secreto', 1000);
  assert.equal(billeteValido(b, yo, 'secreto', 2000), true);
  for (const otro of [{ ...yo, userId: 'v' }, { ...yo, email: 'b@x.test' }, { ...yo, sesionId: 't' }, { ...yo, sesionId: null }]) {
    assert.equal(billeteValido(b, otro, 'secreto', 2000), false);
  }
  assert.equal(billeteValido(b, yo, 'otro', 2000), false);
  assert.equal(billeteValido(b, yo, 'secreto', 1000 + MINUTOS_BILLETE * 60_000), false);
  for (const malo of [undefined, '', 'x', '9999999999999.abc', `9999999999999.${b.split('.')[1]}`]) {
    assert.equal(billeteValido(malo, yo, 'secreto', 2000), false);
  }
});
