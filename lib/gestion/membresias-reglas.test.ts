import { test } from 'node:test';
import assert from 'node:assert/strict';
import { membresiasDe, ventaDe } from './membresias-reglas.ts';

const HOY = '2026-12-26';
const plan = (id: string, extra: Record<string, unknown> = {}) => ({ id, nombre: id, tipo: 'BONO' as const, precio: 90, sesiones: 10, validezDias: 60, activo: true, ...extra });
const tiene = (planId: string, socioId: string, extra: Record<string, unknown> = {}) => ({ planId, socioId, estado: 'ACTIVA', fechaInicio: '2026-12-01', fechaFin: '2027-01-01', ...extra });

test('primero lo que se vende; dentro, cuotas, bonos y sueltas, de menos a más precio', () => {
  const orden = membresiasDe([
    plan('retirada', { activo: false }), plan('suelta', { tipo: 'PUNTUAL', precio: 15 }), plan('bono-20', { precio: 160 }), plan('bono-10'),
    plan('cuota', { tipo: 'MENSUAL', precio: 200, limiteSemanal: 2 }),
  ], [], [], HOY).map((m) => m.id);
  assert.deepEqual(orden, ['cuota', 'bono-10', 'bono-20', 'suelta', 'retirada']);
});

test('cada tarifa con lo que incluye, como en el panel', () => {
  const [cuota, bono] = membresiasDe([plan('bono'), plan('cuota', { tipo: 'MENSUAL', precio: 240, sesiones: null, limiteSemanal: 2, periodicidadMeses: 3, matricula: 30 })], [], [], HOY);
  assert.deepEqual([cuota.periodo, cuota.incluye, cuota.caducidad, cuota.porSesion, cuota.matricula], ['trimestre', '2 clases por semana', 'Se renueva cada trimestre', null, 30]);
  assert.deepEqual([bono.periodo, bono.incluye, bono.caducidad, bono.porSesion, bono.matricula], [null, '10 sesiones', 'Caduca a los 60 días', 9, 0]);
});

test('cuenta personas con ella en vigor: ni dos veces a la misma, ni a quien se le acabó', () => {
  const [m] = membresiasDe([plan('a')], [
    tiene('a', 'c1'), tiene('a', 'c1'), tiene('a', 'c2', { fechaFin: null }), tiene('a', 'c3', { fechaFin: '2026-12-25' }), tiene('a', 'c4', { estado: 'CANCELADA' }), tiene('otra', 'c5'),
  ], [], HOY);
  assert.equal(m.clientes, 2);
});

test('a qué clases da acceso y hasta cuándo es la oferta: sin tipos, a todas', () => {
  const tipos = [{ id: 't1', nombre: 'Mat' }, { id: 't2', nombre: 'Reformer' }, { id: 't3', nombre: 'Yoga' }];
  const [a, b] = membresiasDe([plan('a', { precio: 1, tiposClaseIds: ['t2', 't1'], ofertaHasta: '2027-01-31' }), plan('b', { precio: 2 })], [], tipos, HOY);
  assert.deepEqual([a.clases, a.ofertaHasta, b.clases, b.ofertaHasta], [['Mat', 'Reformer'], '2027-01-31', [], null]);
});

test('en qué está: a la venta, no a la venta o borrador', () => {
  const de = (activo: boolean, precio: number, cerrada = false) => ventaDe({ activo, precio, ventaCerrada: cerrada });
  assert.deepEqual(de(true, 10), { texto: 'A la venta', tono: 'exito' });
  assert.deepEqual(de(false, 10), { texto: 'No a la venta' });
  assert.deepEqual(de(false, 0), { texto: 'Borrador', tono: 'info' });
  assert.deepEqual(de(true, 10, true), { texto: 'Venta cerrada' });
  assert.deepEqual(de(false, 10, true), { texto: 'No a la venta' });
});

test('un bono combinado solo está a la venta con la venta abierta; una cuota con reparto y un bono normal, siempre', () => {
  const reparto = [{ id: 'g1', sesiones: 2, tipos: ['t1'] }, { id: 'g2', sesiones: 2, tipos: ['t2'] }];
  const planes = [plan('combinado', { repartoSesiones: reparto }), plan('cuota', { tipo: 'MENSUAL', repartoSesiones: reparto }), plan('normal')];
  const textos = (abierta?: boolean | null) => Object.fromEntries(membresiasDe(planes, [], [], HOY, abierta).map((m) => [m.id, ventaDe(m).texto]));
  assert.deepEqual(textos(true), { combinado: 'A la venta', cuota: 'A la venta', normal: 'A la venta' });
  for (const cerrada of [false, null, undefined]) assert.deepEqual(textos(cerrada), { combinado: 'Venta cerrada', cuota: 'A la venta', normal: 'A la venta' });
});
