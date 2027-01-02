import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AVISO_COBRO, enlaceDeLaHoja, leeAvisoDeCobro } from './hoja.ts';

test('con un cobro en marcha se reabre la misma hoja; sin él, la pedida', () => {
  assert.equal(enlaceDeLaHoja('/a', '/b', true), '/a');
  assert.equal(enlaceDeLaHoja('/a', '/b', false), '/b');
  assert.equal(enlaceDeLaHoja(null, '/b', true), '/b');
});

test('solo cuenta el aviso de cobro del propio origen', () => {
  const o = 'https://tentare.app';
  assert.equal(leeAvisoDeCobro(o, { tipo: AVISO_COBRO, enVuelo: true }, o), true);
  assert.equal(leeAvisoDeCobro(o, { tipo: AVISO_COBRO, enVuelo: false }, o), false);
  assert.equal(leeAvisoDeCobro('https://otra.example', { tipo: AVISO_COBRO, enVuelo: true }, o), null);
  assert.equal(leeAvisoDeCobro(o, { tipo: 'otra' }, o), null);
  assert.equal(leeAvisoDeCobro(o, null, o), null);
});
