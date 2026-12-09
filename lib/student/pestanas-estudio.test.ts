import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pestanasDelEstudio } from './pestanas-estudio.ts';

test('sin On Demand, las cuatro de siempre', () => {
  assert.deepEqual(pestanasDelEstudio(false).map((p) => p.label), ['Inicio', 'Clases', 'Bonos', 'Comunidad']);
});

test('con On Demand encendido por el estudio, va entre Clases y Bonos y lleva a su pantalla', () => {
  const p = pestanasDelEstudio(true);
  assert.deepEqual(p.map((x) => x.label), ['Inicio', 'Clases', 'On Demand', 'Bonos', 'Comunidad']);
  assert.equal(p.find((x) => x.label === 'On Demand')?.ruta, '/ondemand');
});
