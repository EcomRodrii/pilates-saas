import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decidirCapaGlobal, proximasDe } from './capa-global.ts';

test('apagada de serie; el interruptor la enciende para todos', () => {
  for (const v of [undefined, '', 'off', 'true']) assert.equal(decidirCapaGlobal(v, null, null), false);
  assert.equal(decidirCapaGlobal('on', null, null), true);
});

test('en un móvil se prueba con ?nueva=1, y ?nueva=0 la quita aunque esté encendida', () => {
  assert.equal(decidirCapaGlobal(undefined, '1', null), true);
  assert.equal(decidirCapaGlobal(undefined, null, '1'), true);
  assert.equal(decidirCapaGlobal('on', '0', '1'), false);
  assert.equal(decidirCapaGlobal('on', null, '0'), false);
  assert.equal(decidirCapaGlobal(undefined, 'otra', null), false);
});

test('las próximas: sin las pasadas ni las canceladas, la más cercana primero', () => {
  const r = (inicio: string, cancelada = false) => ({ studio_id: 's', sesiones: { inicio, cancelada, tipo_clase_id: null, instructor_id: null } });
  const lista = [r('2026-12-12T10:00:00Z'), r('2026-12-01T10:00:00Z'), r('2026-12-09T10:00:00Z', true), r('2026-12-10T10:00:00+01:00')];
  assert.deepEqual(proximasDe(lista, new Date('2026-12-08T00:00:00Z')).map((x) => x.sesiones.inicio), ['2026-12-10T10:00:00+01:00', '2026-12-12T10:00:00Z']);
});
