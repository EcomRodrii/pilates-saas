import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abiertaSinFicha } from './sin-ficha.ts';

const base = '/portal/estudio';

test('se puede mirar el inicio, el horario, una clase y los bonos', () => {
  for (const r of ['', '/', '/calendario', '/reservar', '/reservar/ses-1', '/reservar/ses-1?reservar=1', '/comprar?para=x', '/instructoras']) {
    assert.equal(abiertaSinFicha(base + r, base), true, r);
  }
});

test('lo suyo sigue pidiendo el alta', () => {
  for (const r of ['/mis-reservas', '/perfil', '/mensajes', '/pagos', '/bonos', '/notificaciones', '/reservar/confirmacion']) {
    assert.equal(abiertaSinFicha(base + r, base), false, r);
  }
});

test('otro estudio no cuela por empezar igual', () => {
  assert.equal(abiertaSinFicha('/portal/estudio-2/calendario', base), false);
});
