import { test } from 'node:test';
import assert from 'node:assert/strict';
import { destinoPropio } from './destino-propio.ts';
import { destinoTrasDosPasos } from './doble-factor-portal-reglas.ts';

const enlace = `/whatsapp/vincular/${'a'.repeat(86)}`;

test('tras entrar se vuelve al enlace del chat o a algo del estudio, y a nada más', () => {
  assert.equal(destinoPropio(enlace, '/portal/casa'), enlace);
  assert.equal(destinoPropio('/portal/casa/bonos', '/portal/casa'), '/portal/casa/bonos');
  for (const malo of [null, 'https://mal.example', '//mal.example', `${enlace}/../../x`, `${enlace}?a=1`, '/whatsapp/vincular/corto', '/portal/otra/bonos', `https://mal.example${enlace}`]) {
    assert.equal(destinoPropio(malo, '/portal/casa'), '/portal/casa');
  }
  assert.equal(destinoTrasDosPasos(enlace, 'casa'), enlace);
  assert.equal(destinoTrasDosPasos('/whatsapp/pagar/x', 'casa'), '/portal/casa');
});
