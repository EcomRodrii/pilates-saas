import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hayEventosPorVenir, pestanasDelEstudio, repartirPestanas } from './pestanas-estudio.ts';

test('sin On Demand, las cuatro de siempre', () => {
  assert.deepEqual(pestanasDelEstudio(false).map((p) => p.label), ['Inicio', 'Clases', 'Membresías', 'Comunidad']);
});

test('con On Demand encendido por el estudio, va entre Clases y Membresías y lleva a su pantalla', () => {
  const p = pestanasDelEstudio(true);
  assert.deepEqual(p.map((x) => x.label), ['Inicio', 'Clases', 'On Demand', 'Membresías', 'Comunidad']);
  assert.equal(p.find((x) => x.label === 'On Demand')?.ruta, '/ondemand');
});

test('citas, eventos, productos y tarjeta regalo solo salen si el estudio lo tiene', () => {
  const todo = pestanasDelEstudio(false, { citas: true, eventos: true, productos: true, regalo: true });
  assert.deepEqual(todo.map((x) => x.label), ['Inicio', 'Clases', 'Citas', 'Eventos', 'Membresías', 'Productos', 'Tarjeta regalo', 'Comunidad']);
  assert.deepEqual(pestanasDelEstudio(false, { regalo: true }).map((x) => x.label), ['Inicio', 'Clases', 'Membresías', 'Tarjeta regalo', 'Comunidad']);
});

test('un evento pasado o una publicación normal no encienden Eventos', () => {
  const ahora = Date.parse('2026-12-16T10:00:00Z');
  assert.equal(hayEventosPorVenir([{ tipo: 'TEXTO', eventoFecha: null }, { tipo: 'EVENTO', eventoFecha: '2026-12-01T10:00:00Z' }], ahora), false);
  assert.equal(hayEventosPorVenir([{ tipo: 'EVENTO', eventoFecha: '2026-12-20T10:00:00Z' }], ahora), true);
});

test('arriba caben cinco; el resto se reparte aparte sin cambiar el orden ni perder ninguna', () => {
  const todas = pestanasDelEstudio(true, { citas: true, eventos: true, productos: true, regalo: true });
  const { visibles, resto } = repartirPestanas(todas);
  assert.deepEqual(visibles.map((p) => p.label), ['Inicio', 'Clases', 'Citas', 'Membresías', 'Comunidad']);
  assert.deepEqual(resto.map((p) => p.label), ['Eventos', 'On Demand', 'Productos', 'Tarjeta regalo']);
  assert.deepEqual(repartirPestanas(pestanasDelEstudio(false)).resto, []);
});
