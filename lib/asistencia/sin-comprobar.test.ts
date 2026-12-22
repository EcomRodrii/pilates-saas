import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esNoVinoComprobado, esSinComprobar } from './sin-comprobar.ts';

test('«sin comprobar» es solo el NO_ASISTIO que cerró el sistema', () => {
  assert.equal(esSinComprobar('NO_ASISTIO', 'SISTEMA'), true);
  assert.equal(esSinComprobar('NO_ASISTIO', 'PERSONA'), false);
  assert.equal(esSinComprobar('NO_ASISTIO', null), false, 'anterior a guardar el origen: se trata como siempre');
  assert.equal(esSinComprobar('ASISTIDA', 'SISTEMA'), false, 'el check-in automático es una asistencia, no una duda');
  assert.equal(esSinComprobar('CONFIRMADA', 'SISTEMA'), false);
});

test('«no vino» comprobado: lo que marcó una persona o no tiene origen; nunca lo del sistema', () => {
  assert.equal(esNoVinoComprobado('NO_ASISTIO', 'PERSONA'), true);
  assert.equal(esNoVinoComprobado('NO_ASISTIO', undefined), true);
  assert.equal(esNoVinoComprobado('NO_ASISTIO', 'SISTEMA'), false);
  assert.equal(esNoVinoComprobado('CANCELADA', 'PERSONA'), false);
});
