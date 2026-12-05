import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contarMes, limitesDelMes, textoMes, textoQuedaMes } from './mes-cuota.ts';
import { textoTopes } from './saldo-bono.ts';
import { cuotaConTope, cuotaConTopeMensual, topeDeCuota } from './mi-plan-vista.ts';
import { inicioDelDiaEstudio } from '../utils.ts';

// «Este mes» de una cuota con máximo mensual: la cuenta de la pantalla tiene que ser la del servidor
// (`calcular_excede_limite_mensual`), o diría «te queda una» cuando ya no la deja reservar.

const ventana = (hoy: string) => {
  const { primero, siguiente } = limitesDelMes(hoy);
  return { desde: inicioDelDiaEstudio(primero), hasta: inicioDelDiaEstudio(siguiente) };
};
const r = (inicio: string, parche: Partial<{ estado: string; tipoClaseId: string | null; claseCancelada: boolean | null }> = {}) =>
  ({ estado: 'CONFIRMADA', inicio, tipoClaseId: null, claseCancelada: false, ...parche });
const plan = (limiteMensual: number | null, tiposClaseIds: string[] = []) => ({ limiteMensual, tiposClaseIds });

test('los límites del mes: del día 1 al día 1 del siguiente, también en diciembre', () => {
  assert.deepEqual(limitesDelMes('2028-01-17'), { primero: '2028-01-01', siguiente: '2028-02-01' });
  assert.deepEqual(limitesDelMes('2026-12-31'), { primero: '2026-12-01', siguiente: '2027-01-01' });
  assert.deepEqual(limitesDelMes('2028-02-29'), { primero: '2028-02-01', siguiente: '2028-03-01' });
});

test('cuenta lo del mes y solo lo del mes', () => {
  const v = ventana('2028-01-17');
  const m = contarMes([r('2028-01-03T11:00:00Z'), r('2028-01-24T11:00:00Z'), r('2028-02-02T11:00:00Z'), r('2027-12-20T11:00:00Z')], plan(4), v);
  assert.equal(m?.cuentan, 2);
  assert.equal(m?.limite, 4);
});

test('⚠️ el borde del mes es el de Madrid, no el de UTC', () => {
  // 31 de enero 23:30 UTC = 1 de febrero 00:30 en Madrid (UTC+1): es de FEBRERO.
  assert.equal(contarMes([r('2028-01-31T23:30:00Z')], plan(4), ventana('2028-01-17'))?.cuentan, 0);
  assert.equal(contarMes([r('2028-01-31T23:30:00Z')], plan(4), ventana('2028-02-10'))?.cuentan, 1);
  // 31 de enero 22:30 UTC = 23:30 en Madrid: sigue siendo enero.
  assert.equal(contarMes([r('2028-01-31T22:30:00Z')], plan(4), ventana('2028-01-17'))?.cuentan, 1);
  // En verano (UTC+2) el 30 de junio 22:30 UTC ya es 1 de julio en Madrid.
  assert.equal(contarMes([r('2028-06-30T22:30:00Z')], plan(4), ventana('2028-06-10'))?.cuentan, 0);
  assert.equal(contarMes([r('2028-06-30T22:30:00Z')], plan(4), ventana('2028-07-10'))?.cuentan, 1);
});

test('cuentan confirmada, asistida y no-show; no cuentan cancelada, lista de espera ni pendiente, ni una clase cancelada', () => {
  const v = ventana('2028-01-17');
  const m = contarMes([
    r('2028-01-03T11:00:00Z', { estado: 'CONFIRMADA' }), r('2028-01-04T11:00:00Z', { estado: 'ASISTIDA' }), r('2028-01-05T11:00:00Z', { estado: 'NO_ASISTIO' }),
    r('2028-01-06T11:00:00Z', { estado: 'CANCELADA' }), r('2028-01-07T11:00:00Z', { estado: 'LISTA_ESPERA' }),
    r('2028-01-08T11:00:00Z', { estado: 'PENDIENTE_APROBACION' }), r('2028-01-09T11:00:00Z', { claseCancelada: true }),
  ], plan(10), v);
  assert.equal(m?.cuentan, 3);
});

test('solo cuentan los tipos que cubre el plan (vacío = todos)', () => {
  const v = ventana('2028-01-17');
  const rs = [r('2028-01-03T11:00:00Z', { tipoClaseId: 'mat' }), r('2028-01-04T11:00:00Z', { tipoClaseId: 'maquina' })];
  assert.equal(contarMes(rs, plan(4, ['mat']), v)?.cuentan, 1);
  assert.equal(contarMes(rs, plan(4), v)?.cuentan, 2);
});

test('sin máximo mensual no hay cuenta (nunca un «0 de 0» inventado)', () => {
  assert.equal(contarMes([r('2028-01-03T11:00:00Z')], plan(null), ventana('2028-01-17')), null);
  assert.equal(contarMes([r('2028-01-03T11:00:00Z')], plan(0), ventana('2028-01-17')), null);
});

test('los textos: «3 de 4», lo que queda, y el máximo lleno dice que una recuperación no vale', () => {
  assert.equal(textoMes({ limite: 4, cuentan: 3 }), '3 de 4');
  assert.equal(textoMes({ limite: 4, cuentan: 5 }), '5 clases · tu cuota incluye 4');
  assert.equal(textoQuedaMes({ limite: 4, cuentan: 3 }), 'Te queda 1 clase hasta fin de mes.');
  assert.equal(textoQuedaMes({ limite: 4, cuentan: 1 }), 'Te quedan 3 clases hasta fin de mes.');
  assert.match(textoQuedaMes({ limite: 4, cuentan: 4 }), /Ya tienes todas las de este mes\. Una recuperación no vale/);
  assert.match(textoQuedaMes({ limite: 4, cuentan: 6 }), /Ya tienes todas/);
});

test('el tope en palabras: el mensual solo, el semanal solo, y los dos', () => {
  assert.equal(textoTopes({ limiteMensual: 4 }, {}), '4 clases al mes');
  assert.equal(textoTopes({ limiteMensual: 1 }, {}), '1 clase al mes');
  assert.equal(textoTopes({ limiteSemanal: 2 }, {}), '2 clases a la semana');
  assert.equal(textoTopes({ limiteSemanal: 2, limiteMensual: 6 }, {}), '2 clases a la semana · 6 clases al mes');
  assert.equal(textoTopes({ limiteMensual: 4 }, {}, { hasta: true }), 'hasta 4 clases al mes');
  assert.equal(textoTopes({}, {}), null);
  assert.equal(textoTopes({ limiteMensual: null }, {}), null);
});

test('la tarjeta de la cuota: el mensual no enciende el bloque de la SEMANA, tiene el suyo', () => {
  assert.equal(cuotaConTope({ limiteSemanal: null, limitePorTipo: {} }), false);
  assert.equal(cuotaConTopeMensual({ limiteMensual: 4 }), true);
  assert.equal(cuotaConTopeMensual({ limiteMensual: null }), false);
  assert.equal(cuotaConTopeMensual({}), false);
  assert.equal(topeDeCuota({ limiteSemanal: null, limiteMensual: 4, limitePorTipo: {} }), '4 clases al mes');
  assert.equal(topeDeCuota({ limiteSemanal: null, limiteMensual: null, limitePorTipo: {} }), 'sin máximo semanal');
});
