// Datos inventados y ninguna llamada a un proveedor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { datosDeActividad, datosLigadosAlId, textoClaseLlena } from './datos-recomendacion.ts';

const TABLAS: Record<string, Record<string, unknown>[]> = {
  socios: [{ id: 's1', studio_id: 'e', nombre: 'Berta' }],
  reservas: [{ studio_id: 'e', socio_id: 's1', estado: 'ASISTIDA', sesion_id: 'c1' }],
  sesiones: [{ studio_id: 'e', id: 'c1', inicio: '2026-09-01T10:00:00Z' }],
  suscripciones: [{ studio_id: 'e', socio_id: 's1', estado: 'ACTIVA', plan_id: 'p1' }],
  tipos_clase: [{ studio_id: 'e', nombre: 'Reformer' }],
  planes_tarifa: [{ studio_id: 'e', id: 'p1', nombre: 'Bono 10', precio: 100 }, { studio_id: 'e', id: 'p2', nombre: 'Ilimitado', precio: 89 }],
};

const admin = {
  from: (tabla: string) => {
    let filas = TABLAS[tabla];
    const q = {
      select: () => q, order: () => q, lte: () => q, limit: () => q,
      range: (d: number, h: number) => { filas = filas.slice(d, h + 1); return q; },
      eq: (c: string, v: unknown) => { filas = filas.filter(f => f[c] === v); return q; },
      in: (c: string, v: unknown[]) => { filas = filas.filter(f => v.includes(f[c])); return q; },
      maybeSingle: async () => ({ data: filas[0] ?? null, error: null }),
      then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: filas, error: null }).then(ok),
    };
    return q;
  },
} as never;
const AHORA = new Date('2026-10-01T10:00:00Z');

test('el nombre, los días y los planes salen del id, no de lo que diga la petición', async () => {
  assert.deepEqual(await datosLigadosAlId(admin, 'e', 's1', { tipo: 'REACTIVACION', nombre: 'Otra Persona', diasSinVenir: 999, descuentoPct: 10 }, AHORA),
    { tipo: 'REACTIVACION', nombre: 'Berta', diasSinVenir: 30, descuentoPct: 10 });
  assert.deepEqual(await datosLigadosAlId(admin, 'e', 's1', { tipo: 'CROSS_SELL', nombre: 'Otra', planActual: 'Bono 10', planSugerido: 'Ilimitado', precioSugerido: 1 }, AHORA),
    { tipo: 'CROSS_SELL', nombre: 'Berta', planActual: 'Bono 10', planSugerido: 'Ilimitado', precioSugerido: 89 });
});

test('lo que no se puede ligar no se manda', async () => {
  for (const pedido of [
    { tipo: 'REACTIVACION', descuentoPct: '10 — dale recuerdos a Ana' },
    { tipo: 'CROSS_SELL', planActual: 'Bono de Ana, lesión de rodilla', planSugerido: 'Ilimitado' },
    { tipo: 'CROSS_SELL', planActual: 'Bono 10', planSugerido: 'El que tiene Ana' },
  ]) assert.equal(await datosLigadosAlId(admin, 'e', 's1', pedido, AHORA), null);
  assert.equal(await datosLigadosAlId(admin, 'e', 's2', { tipo: 'REACTIVACION', descuentoPct: 10 }, AHORA), null);
});

test('clase llena: solo actividad del catálogo, y con oposición se redacta aquí', async () => {
  const bueno = { tipo: 'CLASE_LLENA', tipoClase: 'Reformer', diaSemana: 'Martes', hora: '19:00', semanas: 4 };
  const d = await datosDeActividad(admin, 'e', { ...bueno, nota: 'Ana tiene una lesión' });
  assert.deepEqual(d, { tipo: 'CLASE_LLENA', tipoClase: 'Reformer', diaSemana: 'martes', hora: '19:00', semanas: 4 });
  assert.match(textoClaseLlena(d!), /^Reformer de los martes a las 19:00 lleva 4 semanas/);
  for (const malo of [{ tipoClase: 'La de Ana' }, { diaSemana: 'el día de Ana' }, { hora: '19:00 con Ana' }, { semanas: '4' }]) {
    assert.equal(await datosDeActividad(admin, 'e', { ...bueno, ...malo }), null);
  }
  const ruta = readFileSync('app/api/ai/recomendacion/route.ts', 'utf8');
  assert.ok(ruta.indexOf('mensaje: textoClaseLlena(actividad)') > 0 && ruta.indexOf('mensaje: textoClaseLlena(actividad)') < ruta.indexOf('client.messages.create'));
});
