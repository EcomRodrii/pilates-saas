import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apilar, pestanaActiva } from './navegacion.ts';

const recorrer = (...rutas: string[]) => rutas.reduce<string[]>(apilar, []);

test('volver desapila: desde la primera pantalla no queda nada a lo que volver dentro', () => {
  assert.equal(recorrer('/manager/agenda', '/manager/clase/a').length, 2);
  assert.deepEqual(recorrer('/manager/agenda', '/manager/clase/a', '/manager/agenda'), ['/manager/agenda']);
  assert.equal(recorrer('/manager/clase/a').length, 1);
});

test('una clase abierta desde la agenda deja marcada la agenda', () => {
  assert.equal(pestanaActiva(recorrer('/manager/hoy', '/manager/agenda', '/manager/clase/a'), '/manager/clase/a'), '/manager/agenda');
  assert.equal(pestanaActiva([], '/manager/clase/a'), '/manager/hoy');
  assert.equal(pestanaActiva([], '/manager/clientes/x'), '/manager/clientes');
  assert.equal(pestanaActiva([], '/manager/perfil'), '/manager/mas');
  for (const r of ['cobros', 'informes', 'equipo', 'equipo/x', 'kiosco']) assert.equal(pestanaActiva([], `/manager/${r}`), '/manager/mas');
  // Una ficha abierta desde «Buscar» sigue siendo de la búsqueda.
  assert.equal(pestanaActiva(recorrer('/manager/hoy', '/manager/buscar', '/manager/clientes/x'), '/manager/clientes/x'), '/manager/buscar');
});
