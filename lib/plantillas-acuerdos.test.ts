import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarEntradaPlantilla, NOMBRE_PLANTILLA_MAX } from './plantillas-acuerdos.ts';

const tipos = new Set(['t1', 't2']);
const base = { nombre: ' Reformer ', texto: ' Texto ', modo: 'una_vez', obligatoria: true, tiposClaseIds: ['t1', 't1'] };

test('valida y normaliza: recorta, deduplica tipos', () => {
  const r = validarEntradaPlantilla(base, tipos);
  assert.ok(r.ok);
  if (r.ok) assert.deepEqual(r.valor, { nombre: 'Reformer', texto: 'Texto', modo: 'una_vez', obligatoria: true, tiposClaseIds: ['t1'] });
});

test('null o ausente = todas las clases', () => {
  for (const t of [null, undefined]) {
    const r = validarEntradaPlantilla({ ...base, tiposClaseIds: t }, tipos);
    assert.ok(r.ok && r.valor.tiposClaseIds === null);
  }
});

test('rechaza tipo ajeno, lista vacía y tipos no texto', () => {
  assert.equal(validarEntradaPlantilla({ ...base, tiposClaseIds: ['t9'] }, tipos).ok, false);
  assert.equal(validarEntradaPlantilla({ ...base, tiposClaseIds: [] }, tipos).ok, false);
  assert.equal(validarEntradaPlantilla({ ...base, tiposClaseIds: [1] }, tipos).ok, false);
  assert.equal(validarEntradaPlantilla({ ...base, tiposClaseIds: 't1' }, tipos).ok, false);
});

test('rechaza nombre/texto vacíos o largos, modo y obligatoria inválidos', () => {
  assert.equal(validarEntradaPlantilla({ ...base, nombre: '  ' }, tipos).ok, false);
  assert.equal(validarEntradaPlantilla({ ...base, nombre: 'x'.repeat(NOMBRE_PLANTILLA_MAX + 1) }, tipos).ok, false);
  assert.equal(validarEntradaPlantilla({ ...base, texto: '' }, tipos).ok, false);
  assert.equal(validarEntradaPlantilla({ ...base, modo: 'siempre' }, tipos).ok, false);
  assert.equal(validarEntradaPlantilla({ ...base, obligatoria: 'si' }, tipos).ok, false);
  assert.equal(validarEntradaPlantilla(null, tipos).ok, false);
});
