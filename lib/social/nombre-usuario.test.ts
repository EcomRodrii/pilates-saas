import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generarNombreUsuario, normalizarBusqueda, normalizarNombreUsuario } from './nombre-usuario.ts';

test('el nombre generado es legible, con número y dentro del límite de la base de datos', () => {
  for (let i = 0; i < 200; i++) {
    const n = generarNombreUsuario();
    assert.match(n, /^[a-z]+\d{3}$/);
    assert.ok(n.length >= 3 && n.length <= 20);
  }
  assert.equal(generarNombreUsuario(() => 0), 'lunaveloz100');
});

test('la búsqueda acepta «@» y espacios sueltos, y rechaza lo que no puede ser un nombre', () => {
  assert.equal(normalizarBusqueda('  @LunaVeloz482 '), 'LunaVeloz482');
  assert.equal(normalizarBusqueda('ab'), null);
  assert.equal(normalizarBusqueda('luna veloz'), null);
  assert.equal(normalizarBusqueda("x'); drop"), null);
});

test('la elección exige ASCII sin limpiar espacios, Unicode ni controles', () => {
  assert.equal(normalizarNombreUsuario('Ana123'), 'ana123');
  assert.equal(normalizarNombreUsuario('a'.repeat(20)), 'a'.repeat(20));
  for (const n of ['ab', 'a'.repeat(21), '@ana', ' ana', 'ana ', 'ana\n', 'ana\r',
    'niño', 'josé', 'a\u0301na', 'аna', 'αna', 'عربي', '中文名字', 'ユーザー',
    'ana😀', 'ana\u200b', 'ana\u202e', 'ana\u0000', 'ａｎａ', 'ana<script>',
    'ana/', 'ana\\', 'ana;', 'ana"', "ana'", 'ana_nombre', 'ana-nombre']) {
    assert.equal(normalizarNombreUsuario(n), null, JSON.stringify(n));
  }
  assert.equal(normalizarBusqueda('@FénixSerena123'), 'FénixSerena123', 'los legados siguen siendo encontrables');
});
