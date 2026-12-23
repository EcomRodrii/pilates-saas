import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cuotaParaPlazaFija, frenaElReparto } from './plazas-fijas-reglas.ts';
import { tieneCuotaQueCubre } from './student/plaza-fija.ts';
import type { PlanTarifa, Suscripcion } from './types';

const planes = [
  { id: 'mixta', tipo: 'MENSUAL', repartoSesiones: [{ id: 'g', sesiones: 2, tipos: ['reformer'] }] },
  { id: 'libre', tipo: 'MENSUAL' },
] as unknown as PlanTarifa[];
const sus = (planId: string) => ({ id: planId, socioId: 's', planId, estado: 'ACTIVA', fechaFin: null }) as Suscripcion;

test('una cuota repartida por actividad no da clase fija, y se sabe que es por eso', () => {
  assert.equal(cuotaParaPlazaFija('s', [sus('mixta')], planes, '2027-01-10', 'reformer'), null);
  assert.equal(tieneCuotaQueCubre([sus('mixta')], planes, '2027-01-10', 'reformer'), false);
  assert.equal(frenaElReparto('s', [sus('mixta')], planes, '2027-01-10', 'reformer'), true);
});

test('con otra cuota sin reparto sí la hay, y sin cuota el motivo no es el reparto', () => {
  assert.equal(cuotaParaPlazaFija('s', [sus('mixta'), sus('libre')], planes, '2027-01-10', 'reformer')?.id, 'libre');
  assert.equal(frenaElReparto('s', [sus('mixta'), sus('libre')], planes, '2027-01-10', 'reformer'), false);
  assert.equal(frenaElReparto('s', [], planes, '2027-01-10', 'reformer'), false);
});

test('con la clase fija permitida en la tarifa, la cuota repartida la da y la normal sigue pagando antes', () => {
  const abiertos = [{ ...planes[0], plazaFijaConReparto: true }, ...planes.slice(1)];
  assert.equal(cuotaParaPlazaFija('s', [sus('mixta')], abiertos, '2027-01-10', 'reformer')?.id, 'mixta');
  assert.equal(frenaElReparto('s', [sus('mixta')], abiertos, '2027-01-10', 'reformer'), false);
  assert.equal(cuotaParaPlazaFija('s', [sus('mixta'), sus('libre')], abiertos, '2027-01-10', 'reformer')?.id, 'libre');
});
