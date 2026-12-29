import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cuotasDelMes, mesDeLaCuota, type ReciboCuota } from './cuotas-del-mes.ts';

const r = (id: string, socio: string, estado: string, venc: string, extra: Partial<ReciboCuota> = {}): ReciboCuota =>
  ({ id, socioId: socio, suscripcionId: `sus-${socio}`, estado, importe: 50, fechaVencimiento: venc, esRenovacion: true, ...extra });
const sus = (socio: string, estado = 'ACTIVA', planId = 'mensual') => ({ id: `sus-${socio}`, socioId: socio, planId, estado });
const planes = [{ id: 'mensual', tipo: 'MENSUAL', periodicidadMeses: 1 }, { id: 'bono', tipo: 'BONO' }];

test('con «cobrar el día 1», la renovación que vence a fin de mes es la cuota del mes siguiente', () => {
  assert.equal(mesDeLaCuota(r('1', 'a', 'PENDIENTE', '2026-11-30'), true), '2026-12');
  assert.equal(mesDeLaCuota(r('1', 'a', 'PENDIENTE', '2026-11-27'), true), '2026-12');
  assert.equal(mesDeLaCuota(r('1', 'a', 'PENDIENTE', '2026-12-31'), true), '2027-01');
  assert.equal(mesDeLaCuota(r('1', 'a', 'PENDIENTE', '2026-11-30'), false), '2026-11');
  assert.equal(mesDeLaCuota(r('1', 'a', 'COBRADO', '2026-12-03', { esRenovacion: false }), true), '2026-12');
});

test('pagadas, pendientes y sin recibo; ni bonos ni anulados ni bajas', () => {
  const filas = cuotasDelMes({
    mes: '2026-12', mesActual: '2026-12', alineadoDia1: true, planes,
    suscripciones: [sus('a'), sus('b'), sus('c'), sus('d', 'ACTIVA', 'bono'), sus('e', 'CANCELADA')],
    recibos: [r('1', 'a', 'COBRADO', '2026-11-30'), r('2', 'b', 'PENDIENTE', '2026-11-27'), r('3', 'c', 'ANULADO', '2026-11-30'), r('4', 'd', 'PENDIENTE', '2026-11-30')],
  });
  assert.deepEqual(filas.map((f) => [f.socioId, f.estado, f.importe]).sort(), [['a', 'PAGADA', 50], ['b', 'PENDIENTE', 50], ['c', 'SIN_RECIBO', 0]]);
});

test('en un mes pasado solo sale quien tuvo recibo ese mes', () => {
  const filas = cuotasDelMes({ mes: '2026-11', mesActual: '2026-12', alineadoDia1: true, planes, suscripciones: [sus('a'), sus('b')], recibos: [r('1', 'a', 'COBRADO', '2026-10-31')] });
  assert.deepEqual(filas.map((f) => f.socioId), ['a']);
});

test('la parte proporcional al día 1 es del mes que cubre, no del siguiente', () => {
  // Cuota que acaba el 3 de enero: el recibo parcial paga del 4 al 31 de enero.
  assert.equal(mesDeLaCuota(r('rec-aline-sus-a-2027-01-03', 'a', 'PENDIENTE', '2027-01-03'), true), '2027-01');
  assert.equal(mesDeLaCuota(r('rec-aline-sus-a-2027-01-03', 'a', 'COBRADO', '2027-01-03'), false), '2027-01');
  // Y la cuota entera de febrero sigue siendo de febrero.
  assert.equal(mesDeLaCuota(r('rec-renov-sus-a-2027-02', 'a', 'PENDIENTE', '2027-01-31'), true), '2027-02');
});
