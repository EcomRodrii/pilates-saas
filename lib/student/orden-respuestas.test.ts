import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearOrdenDeRespuestas } from './orden-respuestas.ts';

test('en orden, valen todas', () => {
  const o = crearOrdenDeRespuestas();
  const a = o.empezar(); assert.ok(o.vale(a)); o.aplicar(a);
  const b = o.empezar(); assert.ok(o.vale(b));
});

test('una respuesta vieja no pisa a la nueva', () => {
  const o = crearOrdenDeRespuestas();
  const a = o.empezar(); const b = o.empezar();
  o.aplicar(b);
  assert.equal(o.vale(a), false);
});

test('si la nueva falla, la anterior que llega bien sigue valiendo', () => {
  const o = crearOrdenDeRespuestas();
  const a = o.empezar(); o.empezar();
  assert.ok(o.vale(a));
});

test('tras cambiar de cuenta no vale nada de lo que ya había salido, aunque la nueva falle', () => {
  const o = crearOrdenDeRespuestas();
  const a1 = o.empezar(); const a2 = o.empezar();
  o.olvidar();
  const b = o.empezar();
  assert.deepEqual([a1, a2, b].map(o.vale), [false, false, true]);
});
