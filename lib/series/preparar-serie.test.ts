import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filasDeSerieNueva, omitidasDeLaSerie } from './preparar-serie.ts';

test('la fila lleva el patrón y las fechas omitidas como excluidas', () => {
  const { serie, periodo } = filasDeSerieNueva({
    serieId: 'serie-abcd', cadaSemanas: 2, semanaDelMes: null, sinFin: true,
    fechas: ['2027-01-19', '2027-01-05'], omitidas: ['2027-02-02'],
  }, 'st', null);
  assert.deepEqual([serie.cada_semanas, serie.renovacion_automatica, serie.semanas_periodo], [2, true, 5]);
  assert.deepEqual([periodo.desde, periodo.hasta, periodo.sesiones_creadas], ['2027-01-05', '2027-01-19', 2]);
  assert.deepEqual(periodo.omitidas, [{ fecha: '2027-02-02', motivo: 'excluida' }]);
});

test('cada serie recibe solo las omitidas de sus días', () => {
  assert.deepEqual(omitidasDeLaSerie(['2027-01-05'], ['2027-01-12', '2027-01-14']), ['2027-01-12']);
});
