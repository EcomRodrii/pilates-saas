import { test } from 'node:test';
import assert from 'node:assert/strict';
import { debeVerAvisoAppStore } from './aviso-app-store.ts';

test('lo ven la propietaria y la gerencia; recepción, instructoras y quien aún no tiene rol, no', () => {
  assert.equal(debeVerAvisoAppStore('PROPIETARIO', false), true);
  assert.equal(debeVerAvisoAppStore('MANAGER', false), true);
  for (const rol of ['RECEPCION', 'INSTRUCTOR', null, undefined, '']) assert.equal(debeVerAvisoAppStore(rol, false), false, String(rol));
});

test('cerrado una vez, no vuelve', () => {
  assert.equal(debeVerAvisoAppStore('PROPIETARIO', true), false);
});
