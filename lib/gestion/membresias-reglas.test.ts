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
  ], [], HOY).map((m) => m.id);
  assert.deepEqual(orden, ['cuota', 'bono-10', 'bono-20', 'suelta', 'retirada']);
});

test('cada tarifa con lo que incluye, como en el panel', () => {
  const [cuota, bono] = membresiasDe([plan('bono'), plan('cuota', { tipo: 'MENSUAL', precio: 240, sesiones: null, limiteSemanal: 2, periodicidadMeses: 3, matricula: 30 })], [], HOY);
  assert.deepEqual([cuota.periodo, cuota.incluye, cuota.caducidad, cuota.porSesion, cuota.matricula], ['trimestre', '2 clases por semana', 'Se renueva cada trimestre', null, 30]);
  assert.deepEqual([bono.periodo, bono.incluye, bono.caducidad, bono.porSesion, bono.matricula], [null, '10 sesiones', 'Caduca a los 60 días', 9, 0]);
});

test('cuenta personas con ella en vigor: ni dos veces a la misma, ni a quien se le acabó', () => {
  const [m] = membresiasDe([plan('a')], [
    tiene('a', 'c1'), tiene('a', 'c1'), tiene('a', 'c2', { fechaFin: null }), tiene('a', 'c3', { fechaFin: '2026-12-25' }), tiene('a', 'c4', { estado: 'CANCELADA' }), tiene('otra', 'c5'),
  ], HOY);
  assert.equal(m.clientes, 2);
});

test('en qué está: a la venta, no a la venta o borrador', () => {
  assert.deepEqual(ventaDe({ activo: true, precio: 10 }), { texto: 'A la venta', tono: 'exito' });
  assert.deepEqual(ventaDe({ activo: false, precio: 10 }), { texto: 'No a la venta' });
  assert.deepEqual(ventaDe({ activo: false, precio: 0 }), { texto: 'Borrador', tono: 'info' });
});
