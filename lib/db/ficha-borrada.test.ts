import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Una ficha borrada se quedaba unida a la cuenta y la app de la alumna entraba
// en ella en vez de en la ficha viva (sin plan, sin reservas).
const fuente = readFileSync(new URL('./supabase-data-admin.ts', import.meta.url), 'utf8');
const funcion = (nombre: string) => {
  const desde = fuente.indexOf(`function ${nombre}(`);
  assert.ok(desde > 0, nombre);
  return fuente.slice(desde, fuente.indexOf('\n}\n', desde));
};

test('entrar en la app solo mira fichas vivas y suelta la borrada antes de unir', () => {
  const f = funcion('resolverSociaAutenticada');
  assert.equal(f.match(/\.is\('borrado_en', null\)/g)?.length, 2);
  assert.ok(f.indexOf('soltarFichasBorradas(') < f.indexOf('.update({ auth_user_id: authUserId })'));
});

test('la identidad de la alumna y el alta tampoco usan fichas borradas', () => {
  assert.match(funcion('socioAutenticado'), /\.is\('borrado_en', null\)/);
  const alta = funcion('registrarSociaPublica');
  assert.match(alta, /soltarFichasBorradas\(/);
  assert.match(alta, /\.is\('borrado_en', null\)/);
});
