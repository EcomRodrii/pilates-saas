import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estadoReto, marcoDe, retosConseguidos } from './reto.ts';

const c = (dia: string, ficha = 'a') => ({ dia, ficha });

test('cuatro semanas activas en un mismo estudio desbloquean el marco del mes', () => {
  assert.deepEqual(retosConseguidos(['2026-12-01', '2026-12-08', '2026-12-15', '2026-12-22'].map((d) => c(d))), ['reto-2026-12']);
  assert.deepEqual(retosConseguidos(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].map((d) => c(d))), []);
  assert.deepEqual(retosConseguidos([c('2026-12-01'), c('2026-12-08'), c('2026-12-15', 'b'), c('2026-12-22', 'b')]), []);
  assert.deepEqual(retosConseguidos(['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23'].map((d) => c(d))), []);
});

test('desde cuándo puede sumar la siguiente semana', () => {
  assert.equal(estadoReto(['2026-12-01'], '2026-12-14').siguiente, 'ahora');
  assert.equal(estadoReto(['2026-12-14'], '2026-12-15').siguiente, '2026-12-21');
  assert.equal(estadoReto(['2026-12-29'], '2026-12-30').siguiente, null);
});

test('el marco de un mes tiene nombre y color; uno inventado no', () => {
  assert.equal(marcoDe('reto-2026-12')?.nombre, 'Diciembre 2026');
  assert.equal(marcoDe('reto-2026-13'), null);
  assert.equal(marcoDe('soft')?.nombre, 'Soft Bloom');
});
