import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esNoVinoComprobado, esSinComprobar, estadoParaLaAlumna } from './sin-comprobar.ts';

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

test('para la alumna, «sin comprobar» se lee como una clase sin marcar y no como una falta suya', () => {
  assert.equal(estadoParaLaAlumna('NO_ASISTIO', 'SISTEMA'), 'CONFIRMADA');
  assert.equal(estadoParaLaAlumna('NO_ASISTIO', 'PERSONA'), 'NO_ASISTIO', 'lo que marcó una persona sigue siendo «no vino»');
  assert.equal(estadoParaLaAlumna('NO_ASISTIO', null), 'NO_ASISTIO', 'anterior al origen: como siempre');
  assert.equal(estadoParaLaAlumna('ASISTIDA', 'SISTEMA'), 'ASISTIDA');
  assert.equal(estadoParaLaAlumna('CANCELADA', 'SISTEMA'), 'CANCELADA');
});
