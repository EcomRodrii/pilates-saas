import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clasesDeCuota, etiquetasDeFilas, resumenReparto, textoQuedan, textoReparto } from './reparto-texto.ts';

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

test('el resumen es la descripción del estudio solo si dice las cantidades', () => {
  const suya = '2 clases de Reformer + 2 clases de Yoga o Pilates Fuerza al mes';
  assert.equal(resumenReparto(MIX4, `  ${suya} `), suya);
  assert.equal(resumenReparto(MIX4, null), '4 sesiones al mes');
  assert.equal(resumenReparto(MIX4, 'Perfecto para empezar con Reformer.'), '4 sesiones al mes');
  // Cambió el reparto y no la descripción: la cifra que ya no vale no se enseña (y el 2 de «12» no cuenta como 2).
  assert.equal(resumenReparto([{ sesiones: 3, tipos: ['r'] }, MIX4[1]], suya), '5 sesiones al mes');
  assert.equal(resumenReparto(MIX4, '12 clases al mes'), '4 sesiones al mes');
});

test('las clases de una cuota, por filas y con su nombre completo', () => {
  assert.deepEqual(clasesDeCuota({ repartoSesiones: MIX4 }, nombres), [
    { titulo: '2 al mes', clases: ['Reformer'] },
    { titulo: '2 al mes, a elegir entre', clases: ['Yoga', 'Pilates Fuerza'] },
  ]);
  assert.deepEqual(clasesDeCuota({ tiposClaseIds: ['r', 'y'] }, nombres), [{ titulo: null, clases: ['Reformer', 'Yoga'] }]);
  assert.deepEqual(clasesDeCuota({ tiposClaseIds: [] }, nombres), []);
  // Una fila que no se sabe nombrar: ninguna, no media cuota.
  assert.deepEqual(clasesDeCuota({ repartoSesiones: MIX4 }, { r: 'Reformer' }), []);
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
  assert.equal(resumenDeCompra(compra), 'Mix 4 activo', 'sin saber cuántas, no se promete nada');
});

const ESTUDIO = new Map(Object.entries({
  b: 'Reformer Basic · Nivel 1', j: 'Reformer Jump · Nivel 2', h: 'Hatha Yoga · Multinivel', p: 'Pilates Fuerza · Multinivel', red: 'Red Pilates · Multinivel',
}));

test('saldo: sin niveles, y «Reformer» a secas cuando todas empiezan así y ninguna otra del estudio', () => {
  assert.deepEqual(etiquetasDeFilas([{ tipos: ['b', 'j'] }, { tipos: ['h', 'p'] }], ESTUDIO), ['Reformer', 'Hatha Yoga o Pilates Fuerza']);
});

test('saldo: si el estudio tiene otra que empieza igual y la cuota no la cubre, se nombran', () => {
  const nombres = new Map([...ESTUDIO, ['x', 'Reformer Prenatal']]);
  assert.deepEqual(etiquetasDeFilas([{ tipos: ['b', 'j'] }], nombres), ['Reformer Basic o Reformer Jump']);
});

test('saldo: un nombre corto tampoco puede ser el principio de una que la cuota no cubre', () => {
  const nombres = new Map(Object.entries({ u: 'Reformer · Nivel 1', d: 'Reformer · Nivel 2', j: 'Reformer Jumpboard' }));
  assert.deepEqual(etiquetasDeFilas([{ tipos: ['u', 'd'] }], nombres), ['Reformer · Nivel 1 o Reformer · Nivel 2']);
});

test('saldo: un nivel que la cuota no cubre no se esconde tras el nombre corto', () => {
  const nombres = new Map(Object.entries({ u: 'Reformer · Nivel 1', d: 'Reformer · Nivel 2', y: 'Yoga' }));
  assert.deepEqual(etiquetasDeFilas([{ tipos: ['u'] }], nombres), ['Reformer · Nivel 1']);
  assert.deepEqual(etiquetasDeFilas([{ tipos: ['u', 'y'] }, { tipos: ['d'] }], nombres), ['Reformer · Nivel 1 o Yoga', 'Reformer · Nivel 2']);
  assert.deepEqual(etiquetasDeFilas([{ tipos: ['u', 'd'] }], nombres), ['Reformer']);
});

test('saldo: un principio común que no nombra nada no sirve de etiqueta', () => {
  const nombres = new Map(Object.entries({ y: 'Clase de Yoga', f: 'Clase de Fuerza' }));
  assert.deepEqual(etiquetasDeFilas([{ tipos: ['y', 'f'] }], nombres), ['Clase de Yoga o Clase de Fuerza']);
});

test('saldo: dos filas que solo se distinguen por el nivel llevan el nombre completo', () => {
  const nombres = new Map(Object.entries({ u: 'Pilates · Nivel 1', d: 'Pilates · Nivel 2' }));
  assert.deepEqual(etiquetasDeFilas([{ tipos: ['u'] }, { tipos: ['d'] }], nombres), ['Pilates · Nivel 1', 'Pilates · Nivel 2']);
});
