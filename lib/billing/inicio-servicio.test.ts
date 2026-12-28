import { test } from 'node:test';
import assert from 'node:assert/strict';
import { derechosDeLaEntrega, inicioFuturo, fraseServicio, textoServicio } from './inicio-servicio.ts';
import { prorrateoDeAlta, fechaFinDeEntregaOnline } from './prorrateo.ts';
import { cicloInicialDe } from '../bono-logic.ts';
import { suscripcionVigente } from '../ondemand/acceso.ts';

test('solo un inicio posterior a hoy aplaza', () => {
  assert.equal(inicioFuturo('2027-01-18', '2026-12-28'), '2027-01-18');
  assert.equal(inicioFuturo('2027-01-18', '2027-01-18'), null);
  assert.equal(inicioFuturo(null, '2026-12-28'), null);
  assert.equal(inicioFuturo('18/01/2027', '2026-12-28'), null);
});

test('69 € comprada el 28-dic para el 18-ene: 31,16 € hasta el 31-ene, y la renovación es del 1-feb', () => {
  const plan = { tipo: 'MENSUAL', precio: 69, periodicidadMeses: 1 } as const;
  const pr = prorrateoDeAlta(plan, '2027-01-18', 0, 'online');
  assert.equal(pr?.importe, 31.16);
  assert.equal(pr?.fechaFin, '2027-01-31');
  const { base, derechosDesde } = derechosDeLaEntrega('2027-01-18', '2027-01-18', '2026-12-28');
  assert.deepEqual([base, derechosDesde], ['2027-01-18', '2027-01-18']);
  const porDefecto = cicloInicialDe({ tipo: 'MENSUAL', sesiones: null, validezDias: null, periodicidadMeses: 1 }, base).fechaFin as string;
  const fin = fechaFinDeEntregaOnline({ cicloFinISO: '2027-01-31', hoyISO: base, porDefecto, cuotaCentimos: 6900, importeCuotaCentimos: 3116 });
  assert.equal(fin.fechaFin, '2027-01-31');
});

test('un webhook que llega pasado el inicio conserva lo vendido', () => {
  assert.deepEqual(derechosDeLaEntrega('2027-01-18', '2027-01-18', '2027-01-19'), { base: '2027-01-19', derechosDesde: '2027-01-18' });
});

test('sin venta anticipada no cambia nada; un cobro abierto antes de anunciarla empieza hoy', () => {
  assert.deepEqual(derechosDeLaEntrega(null, null, '2026-12-28'), { base: '2026-12-28', derechosDesde: null });
  assert.deepEqual(derechosDeLaEntrega(null, undefined, '2026-12-28'), { base: '2026-12-28', derechosDesde: null });
  assert.deepEqual(derechosDeLaEntrega(null, '2027-01-18', '2026-12-28'), { base: '2026-12-28', derechosDesde: '2026-12-28' });
});

test('textos de servicio', () => {
  assert.equal(textoServicio('2027-01-18', '2027-01-31'), 'servicio del 18/01/2027 al 31/01/2027');
  assert.match(fraseServicio('2027-01-18', '2027-01-31'), /Se cobra ahora.*18\/01\/2027.*31\/01\/2027/);
});

test('clases online: una cuota comprada por adelantado no abre nada antes de su inicio', () => {
  const s = { planId: 'p', tipoPlan: 'MENSUAL' as const, estado: 'ACTIVA' as const, fechaFin: '2027-01-31', sesionesRestantes: null, derechosDesde: '2027-01-18' };
  assert.equal(suscripcionVigente(s, '2027-01-17'), false);
  assert.equal(suscripcionVigente(s, '2027-01-18'), true);
});
