import test from 'node:test';
import assert from 'node:assert/strict';
import { periodoMesAnterior } from './resumen-mensual-fechas.ts';

test('el informe de enero cubre diciembre del año anterior', () => {
  assert.deepEqual(periodoMesAnterior('2027-01-01'), {
    desde: '2026-12-01', hasta: '2027-01-01', texto: 'Diciembre de 2026',
  });
});

test('el informe de marzo incluye febrero bisiesto y usa fin exclusivo', () => {
  assert.deepEqual(periodoMesAnterior('2028-03-01'), {
    desde: '2028-02-01', hasta: '2028-03-01', texto: 'Febrero de 2028',
  });
});
