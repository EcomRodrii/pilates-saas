import { test } from 'node:test';
import assert from 'node:assert/strict';
import { derechosDeLaEntrega, inicioFuturo, fraseServicio, textoServicio } from './inicio-servicio.ts';
import { prorrateoDeAlta, fechaFinDeEntregaOnline } from './prorrateo.ts';
import { cicloInicialDe } from '../bono-logic.ts';
import { suscripcionVigente } from '../ondemand/acceso.ts';
import { mensajeSinPlan, tieneEntitlementActivo, seArreglaComprando, bonoConsumible, ERROR_SIN_PLAN } from '../bono-logic.ts';
import type { PlanTarifa, Suscripcion } from '../types.ts';
import { calcularEstadoSuscripcion, textoCaducidad } from '../suscripcion-estado.ts';
import { estadoClienta } from '../clientas/estado.ts';
import { estadoDe } from '../membresias/contratadas.ts';
import { asignableEnPanel } from '../planes/asignable.ts';
import { opcionesDeClase } from '../reservar/opciones-de-clase.ts';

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

test('reservar con la cuota sin empezar dice su fecha, sin tocar a quien tiene otra cosa que la cubre', () => {
  const planes = [{ id: 'm', tipo: 'MENSUAL', tiposClaseIds: ['r'] }, { id: 'b', tipo: 'BONO' }] as unknown as PlanTarifa[];
  const futura = { id: '1', socioId: 'a', planId: 'm', estado: 'ACTIVA', fechaFin: '2027-01-31', derechosDesde: '2027-01-18' } as unknown as Suscripcion;
  const bono = { id: '2', socioId: 'a', planId: 'b', estado: 'ACTIVA', fechaFin: null, sesionesRestantes: 3 } as unknown as Suscripcion;
  assert.equal(tieneEntitlementActivo('a', [futura], planes, '2026-12-29', 'r'), false);
  assert.match(mensajeSinPlan('a', [futura], planes, '2026-12-29', 'r'), /empieza el 18\/01\/2027/);
  assert.equal(mensajeSinPlan('a', [futura], planes, '2026-12-29', 'mat'), ERROR_SIN_PLAN);
  assert.equal(mensajeSinPlan('otra', [futura], planes, '2026-12-29', 'r'), ERROR_SIN_PLAN);
  assert.equal(tieneEntitlementActivo('a', [futura, bono], planes, '2026-12-29', 'r'), true);
  assert.equal(tieneEntitlementActivo('a', [futura], planes, '2027-01-18', 'r'), true);
  assert.equal(seArreglaComprando(mensajeSinPlan('a', [futura], planes, '2026-12-29', 'r')), true);
  // Con un bono que sí cubre, hoy se descuenta del bono; desde el inicio manda la cuota.
  assert.equal(bonoConsumible('a', [futura, bono], planes, '2026-12-29', 'r')?.suscripcion.id, '2');
  assert.equal(bonoConsumible('a', [futura, bono], planes, '2027-01-18', 'r'), null);
});

test('en el panel, una cuota sin empezar no sale como activa y dice su fecha', () => {
  const sus = { id: '1', socioId: 'a', planId: 'm', estado: 'ACTIVA', fechaInicio: '2027-01-18', fechaFin: '2027-01-31', sesionesRestantes: null, derechosDesde: '2027-01-18' } as unknown as Suscripcion;
  const plan = { id: 'm', tipo: 'MENSUAL' } as PlanTarifa;
  const antes = calcularEstadoSuscripcion(sus, plan, '2026-12-29');
  assert.equal(antes.kind, 'sin_empezar');
  assert.equal(textoCaducidad(antes), 'Empieza el 18/01/2027');
  assert.equal(calcularEstadoSuscripcion(sus, plan, '2027-01-18').kind, 'recurrente');

  const entrada = { socioId: 'a', activo: true, fechaAlta: '2026-12-29', historialPrevio: false, suscripciones: [sus], planesTarifa: [plan], ultimaAsistencia: null, primeraReserva: null };
  const estado = estadoClienta(entrada, new Date('2026-12-29T10:00:00Z'));
  assert.deepEqual([estado.estado, estado.desde, estado.derecho], ['POR_EMPEZAR', '2027-01-18', false]);
  assert.equal(estadoClienta(entrada, new Date('2027-01-18T10:00:00Z')).estado, 'ACTIVA');

  // «Membresías contratadas» y el Manager.
  assert.equal(estadoDe(sus, plan, 0, '2026-12-29'), 'POR_EMPEZAR');
  assert.equal(estadoDe(sus, plan, 0, '2027-01-18'), 'ACTIVA');
});

test('desde una clase (app y reserva) no se ofrece una cuota que aún no ha empezado', () => {
  const cuota = { id: 'm', tipo: 'MENSUAL', nombre: 'Mensual', precio: 69, activo: true, tiposClaseIds: [] } as unknown as PlanTarifa;
  const ofrecidas = (inicioServicio: string | null) => opcionesDeClase({ planes: [{ ...cuota, inicioServicio } as PlanTarifa], tipoClaseId: 'r', conCuotas: true }).opciones.length;
  assert.equal(ofrecidas(null), 1);
  assert.equal(ofrecidas('2000-01-01'), 1);
  assert.equal(ofrecidas('2099-01-01'), 0);
});

test('el panel y el mostrador no ofrecen asignar una cuota que aún no ha empezado', () => {
  assert.equal(asignableEnPanel({ activo: true, inicioServicio: '2099-01-01' }), false);
  assert.equal(asignableEnPanel({ activo: true, inicioServicio: '2000-01-01' }), true);
  assert.equal(asignableEnPanel({ activo: true }), true);
});
