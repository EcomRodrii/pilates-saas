import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarTrazo, necesitaFirma, esModoFirma, type EntradaNecesitaFirma } from './firma-acuerdos.ts';

const raya = (n = 40): [number, number][] => Array.from({ length: n }, (_, i) => [50 + i * 20, 300 + (i % 2) * 30] as [number, number]);

test('un trazo con firma de verdad se acepta y se redondea', () => {
  const r = validarTrazo([raya(), [[10.4, 20.6], [400, 80], [700, 20]]]);
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(r.trazo[1][0], [10, 21]);
});

test('vacío, un punto o una raya mínima no cuentan como firma', () => {
  for (const x of [undefined, null, [], [[]], [[[5, 5]]], [[[5, 5], [10, 5]]], 'firma', {}]) {
    assert.equal(validarTrazo(x).ok, false, JSON.stringify(x));
  }
});

test('fuera de la cuadrícula, no numérico o demasiado grande se rechaza', () => {
  assert.equal(validarTrazo([[[0, 0], [1001, 5]]]).ok, false);
  assert.equal(validarTrazo([[[0, 0], [-1, 5]]]).ok, false);
  assert.equal(validarTrazo([[[0, 0], ['a', 5]]]).ok, false);
  assert.equal(validarTrazo([[[0, 0], [Number.NaN, 5]]]).ok, false);
  assert.equal(validarTrazo([[[0, 0, 0], [5, 5]]]).ok, false);
  assert.equal(validarTrazo(Array.from({ length: 21 }, () => raya())).ok, false);
  assert.equal(validarTrazo([raya(801)]).ok, false);
  assert.equal(validarTrazo(Array.from({ length: 5 }, () => raya(700))).ok, false);
});

const base: EntradaNecesitaFirma = { activa: true, modo: 'una_vez', hash: 'h1', firmas: [], sesionId: 's1' };

test('apagado o sin texto, nunca se pide firma', () => {
  assert.equal(necesitaFirma({ ...base, activa: false }), false);
  assert.equal(necesitaFirma({ ...base, hash: null }), false);
});

test('«una vez»: firma una vez con el texto vigente y no vuelve a firmar', () => {
  assert.equal(necesitaFirma(base), true);
  assert.equal(necesitaFirma({ ...base, firmas: [{ texto_hash: 'h1', sesion_id: null }] }), false);
  // Firmó otra versión del texto: el estudio lo cambió, vuelve a firmar.
  assert.equal(necesitaFirma({ ...base, firmas: [{ texto_hash: 'h0', sesion_id: null }] }), true);
  // Firmó en una clase concreta con el texto vigente: vale para las demás.
  assert.equal(necesitaFirma({ ...base, firmas: [{ texto_hash: 'h1', sesion_id: 'otra' }] }), false);
});

test('«cada vez»: firma por clase', () => {
  const cada = { ...base, modo: 'cada_vez' as const };
  assert.equal(necesitaFirma(cada), true);
  assert.equal(necesitaFirma({ ...cada, firmas: [{ texto_hash: 'h1', sesion_id: 's1' }] }), false);
  assert.equal(necesitaFirma({ ...cada, firmas: [{ texto_hash: 'h1', sesion_id: 's2' }] }), true);
  assert.equal(necesitaFirma({ ...cada, firmas: [{ texto_hash: 'h0', sesion_id: 's1' }] }), true);
  assert.equal(necesitaFirma({ ...cada, sesionId: null, firmas: [{ texto_hash: 'h1', sesion_id: 's1' }] }), true);
});

test('modos válidos', () => {
  assert.equal(esModoFirma('una_vez'), true);
  assert.equal(esModoFirma('cada_vez'), true);
  assert.equal(esModoFirma('siempre'), false);
});
