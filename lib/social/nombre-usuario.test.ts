import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generarNombreUsuario, normalizarBusqueda } from './nombre-usuario.ts';

test('el nombre generado es legible, con número y dentro del límite de la base de datos', () => {
  for (let i = 0; i < 200; i++) {
    const n = generarNombreUsuario();
    assert.match(n, /^[\p{L}]+\d{3}$/u);
    assert.ok(n.length >= 3 && n.length <= 30);
  }
  assert.equal(generarNombreUsuario(() => 0), 'LunaVeloz100');
});

test('la búsqueda acepta «@» y espacios sueltos, y rechaza lo que no puede ser un nombre', () => {
  assert.equal(normalizarBusqueda('  @LunaVeloz482 '), 'LunaVeloz482');
  assert.equal(normalizarBusqueda('ab'), null);
  assert.equal(normalizarBusqueda('luna veloz'), null);
  assert.equal(normalizarBusqueda("x'); drop"), null);
});
