import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cuotaDeBajaParaEsaClase, ultimoDiaSinCoberturaPorBaja } from './bono-logic.ts';
import { coberturaDeClase } from './reservar/cobertura.ts';
import type { PlanTarifa, Suscripcion } from './types';

const planes = [
  { id: 'cuota', nombre: 'Mensual', tipo: 'MENSUAL' },
  { id: 'bono', nombre: 'Bono 5', tipo: 'BONO', sesiones: 5 },
] as unknown as PlanTarifa[];
const sus = (planId: string, extra: Partial<Suscripcion> = {}) =>
  ({ id: planId, socioId: 's', planId, estado: 'ACTIVA', fechaFin: '2027-02-28', sesionesRestantes: null, ...extra }) as Suscripcion;
const mirar = (lista: Suscripcion[], dia: string) => cuotaDeBajaParaEsaClase('s', lista, planes, '2027-02-20', dia, 'reformer');

test('solo es «de baja» para las clases posteriores al último día', () => {
  const cuota = sus('cuota', { bajaAlVencer: true });
  assert.equal(mirar([cuota], '2027-02-28'), null);
  assert.equal(mirar([cuota], '2027-03-02')?.ultimoDia, '2027-02-28');
  assert.equal(mirar([sus('cuota')], '2027-03-02'), null);
});

test('con un bono se dice cuál paga; con otra cuota que sigue, no hay baja', () => {
  const cuota = sus('cuota', { bajaAlVencer: true });
  const bono = sus('bono', { sesionesRestantes: 2, fechaFin: null });
  assert.equal(mirar([cuota, bono], '2027-03-02')?.bono?.plan.nombre, 'Bono 5');
  assert.equal(mirar([cuota, sus('cuota', { id: 'otra' })], '2027-03-02'), null);
});

test('la hoja del calendario no da por cubierta una clase posterior a la baja', () => {
  const cuota = sus('cuota', { bajaAlVencer: true });
  const cubre = (dia: string) => coberturaDeClase({
    socioId: 's', suscripciones: [cuota], planesTarifa: planes, hoyISO: '2027-02-20', tipoClaseId: 'reformer', precioClaseSuelta: null, diaClaseISO: dia,
  }).estado;
  assert.equal(cubre('2027-02-28'), 'MENSUAL');
  assert.notEqual(cubre('2027-03-02'), 'MENSUAL');
});

test('sin cobro solo se niega si la clase exige plan y no hay bono ni recuperación', () => {
  const cuota = sus('cuota', { bajaAlVencer: true });
  const mirarlo = (lista: Suscripcion[], exige: boolean, recup: { socioId: string; estado: string; caducaEl: string }[] = []) =>
    ultimoDiaSinCoberturaPorBaja('s', lista, planes, recup, '2027-02-20', '2027-03-02', 'reformer', exige);
  assert.equal(mirarlo([cuota], true), '2027-02-28');
  assert.equal(mirarlo([cuota], false), null);
  assert.equal(mirarlo([cuota, sus('bono', { sesionesRestantes: 1, fechaFin: null })], true), null);
  assert.equal(mirarlo([cuota], true, [{ socioId: 's', estado: 'DISPONIBLE', caducaEl: '2027-03-31' }]), null);
});
