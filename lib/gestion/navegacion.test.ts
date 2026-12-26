import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apilar, pestanaActiva, seccionDeLaPila } from './navegacion.ts';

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
  for (const r of ['cobros', 'informes', 'equipo', 'equipo/x', 'membresias', 'ajustes', 'kiosco']) assert.equal(pestanaActiva([], `/manager/${r}`), '/manager/mas');
  // Una ficha abierta desde «Buscar» sigue siendo de la búsqueda.
  assert.equal(pestanaActiva(recorrer('/manager/hoy', '/manager/buscar', '/manager/clientes/x'), '/manager/clientes/x'), '/manager/buscar');
});

test('el menú marca la sección de la que se viene, también desde dentro de ella y con las direcciones del panel', () => {
  const secciones = ['/manager/hoy', '/manager/agenda', '/manager/clientes', '/manager/equipo', '/manager/membresias'];
  const deDonde = (...rutas: string[]) => seccionDeLaPila(recorrer(...rutas), secciones);
  assert.equal(deDonde('/manager/hoy', '/manager/equipo', '/manager/mas'), '/manager/equipo');
  assert.equal(deDonde('/manager/hoy', '/manager/equipo', '/manager/equipo/i-1', '/manager/mas'), '/manager/equipo');
  // Una clase no es una sección: se sigue en la que la abrió.
  assert.equal(deDonde('/manager/agenda', '/manager/clase/a', '/manager/mas'), '/manager/agenda');
  assert.equal(deDonde('/dashboard', '/productos', '/manager/mas'), '/manager/membresias');
  assert.equal(deDonde('/manager/mas'), null);
});

test('en una pantalla del panel, la pestaña de la que cuelga', () => {
  assert.equal(pestanaActiva([], '/clientas/importar'), '/manager/clientes');
  assert.equal(pestanaActiva([], '/calendario/plazas-libres'), '/manager/agenda');
  for (const r of ['/configuracion', '/cobros', '/mensajeria', '/equipo/liquidaciones']) assert.equal(pestanaActiva([], r), '/manager/mas');
  // Abierta desde una clase, sigue siendo de la agenda; desde el menú, del menú.
  assert.equal(pestanaActiva(recorrer('/manager/agenda', '/manager/clase/a', '/calendario'), '/calendario'), '/manager/agenda');
  assert.equal(pestanaActiva(recorrer('/manager/hoy', '/manager/mas', '/calendario/plazas-libres'), '/calendario/plazas-libres'), '/manager/mas');
});

test('en una ventana estrecha del ordenador la barra lleva las direcciones del panel, y marca lo mismo', () => {
  const pila = recorrer('/dashboard', '/manager/mas', '/calendario');
  assert.equal(pestanaActiva(pila, '/calendario'), '/manager/agenda');
  assert.equal(pestanaActiva([], '/dashboard'), '/manager/hoy');
  assert.equal(pestanaActiva(recorrer('/dashboard', '/clientas', '/clientas/a'), '/clientas/a'), '/manager/clientes');
});
