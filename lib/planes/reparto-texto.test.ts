import { test } from 'node:test';
import assert from 'node:assert/strict';
import { textoQuedan, textoReparto } from './reparto-texto.ts';

const nombres = { r: 'Reformer', y: 'Yoga', f: 'Pilates Fuerza' };
const MIX4 = [{ sesiones: 2, tipos: ['r'] }, { sesiones: 2, tipos: ['y', 'f'] }];

test('dice qué incluye, fila a fila', () => {
  assert.equal(textoReparto(MIX4, nombres), '2 de Reformer y 2 de Yoga o Pilates Fuerza, al mes');
  assert.equal(textoReparto([...MIX4, { sesiones: 1, tipos: ['m'] }], new Map(Object.entries({ ...nombres, m: 'Mat' }))),
    '2 de Reformer, 2 de Yoga o Pilates Fuerza y 1 de Mat, al mes');
});

test('sin nombres da el total, nunca un id', () => {
  assert.equal(textoReparto(MIX4, {}), '4 sesiones al mes');
});

test('para una clase concreta, solo su fila', () => {
  assert.equal(textoReparto(MIX4, nombres, { soloTipo: 'f' }), '2 sesiones al mes de Yoga o Pilates Fuerza');
  assert.equal(textoReparto(MIX4, nombres, { soloTipo: 'otra' }), null);
});

test('sin reparto no dice nada', () => {
  assert.equal(textoReparto(null, nombres), null);
  assert.equal(textoReparto([], nombres), null);
});

test('lo que queda de una fila', () => {
  assert.equal(textoQuedan(2, 0), 'Te quedan 2 de 2');
  assert.equal(textoQuedan(2, 1), 'Te queda 1 de 2');
  assert.equal(textoQuedan(2, 3), 'Has usado tus 2');
});

test('la tienda, la web de venta, la app y la compra dicen lo mismo, y nunca «ilimitadas»', async () => {
  const { resumenProducto } = await import('../student/tienda.ts');
  const base = { id: 'p', familia: 'suscripcion', nombre: 'Mix 4', descripcion: null, precio: 69, sesiones: null, validezDias: null, duracionMin: null, limiteSemanal: null, imagenUrl: null, periodicidadMeses: 1, tiposClaseIds: [], limitePorTipo: {} } as const;
  assert.equal(resumenProducto({ ...base, reparto: MIX4 } as never, new Map(Object.entries(nombres))), '2 de Reformer y 2 de Yoga o Pilates Fuerza, al mes');
  assert.equal(resumenProducto(base as never), 'Clases ilimitadas');
  const { resumenPlan } = await import('../reservar/tarjeta-plan.ts');
  const plan = { tipo: 'MENSUAL', precio: 69, sesiones: null, validezDias: null, periodicidadMeses: 1 } as const;
  assert.equal(resumenPlan({ ...plan, repartoSesiones: MIX4 as never }, nombres).incluye, '2 de Reformer y 2 de Yoga o Pilates Fuerza, al mes');
  assert.equal('incluye' in resumenPlan(plan, nombres), false);
  const { textoTopes } = await import('../student/saldo-bono.ts');
  assert.equal(textoTopes({ reparto: MIX4 }, nombres), '2 de Reformer y 2 de Yoga o Pilates Fuerza, al mes');
  const { resumenDeCompra } = await import('../student/estado-compra-reglas.ts');
  const compra = { entregada: true, plan: 'Mix 4', sesionesRestantes: null, fechaFin: null } as const;
  assert.equal(resumenDeCompra({ ...compra, sesionesAlMes: 4 }), 'Mix 4 activo · 4 sesiones al mes');
  assert.equal(resumenDeCompra(compra), 'Mix 4 activo · clases ilimitadas');
});
