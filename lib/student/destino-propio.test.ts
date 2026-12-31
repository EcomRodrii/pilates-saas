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

test('con segmentos ../ no se sale del estudio', () => {
  for (const malo of [
    '/portal/casa/../otra/bonos', '/portal/casa/../../admin', '/portal/casa/%2e%2e/otra', '/portal/casa/.%2E/otra',
    '/portal/casa/..\\otra', '/portal/casa/.\t./otra', '/portal/casa/x/../bonos', '/portal/casa-otra/bonos', '//mal.example/portal/casa/',
  ]) {
    assert.equal(destinoPropio(malo, '/portal/casa'), '/portal/casa', JSON.stringify(malo));
    assert.doesNotMatch(destinoTrasDosPasos(malo, 'casa'), /otra|admin|mal\.example/, JSON.stringify(malo));
  }
  assert.equal(destinoPropio('/portal/casa/reservar?fecha=2027-01-04#tarde', '/portal/casa'), '/portal/casa/reservar?fecha=2027-01-04#tarde');
});

test('el rodeo del código (correo o app) conserva el enlace del chat', () => {
  // login guarda el destino → verificar; con dos pasos se va a `dos-pasos?next=verificar` y al volver lee el guardado.
  assert.equal(destinoTrasDosPasos('/portal/casa/acceso/verificar?via=codigo', 'casa'), '/portal/casa/acceso/verificar?via=codigo');
  assert.equal(destinoPropio(enlace, '/portal/casa'), enlace);
});
