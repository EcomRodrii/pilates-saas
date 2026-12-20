// ROOM 58 · lo que SÍ se puede comprobar sin base de datos: el importe del alta del 18/01/2027 y de la renovación.
// (La ocupación de plazas, la lista de espera y la baja con preaviso se prueban contra Postgres: supabase/tests.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prorrateoDeAlta } from '../billing/prorrateo.ts';
import type { PlanTarifa } from '../types.ts';

const mix4 = { id: 'mix4', nombre: 'Mix 4', precio: 69, tipo: 'MENSUAL', periodicidadMeses: 1 } as unknown as PlanTarifa;

test('alta el 18/01/2027 de una cuota de 69 €: 14 de 31 días = 31,16 €, hasta el 31/01; renovación el 01/02 por 69 €', () => {
  const p = prorrateoDeAlta(mix4, '2027-01-18');
  assert.ok(p, 'la cuota se prorratea');
  assert.equal(p.modo, 'proporcional');
  assert.equal(p.importe, 31.16);
  assert.equal(p.fechaFin, '2027-01-31');
  assert.deepEqual(p.primerCobro, { fecha: '2027-02-01', importe: 69 });
});
