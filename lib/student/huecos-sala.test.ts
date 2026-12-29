import test from 'node:test';
import assert from 'node:assert/strict';
import { pideHueco, spotsActivosDeLaSala } from './huecos-sala.ts';

test('los sitios de UNA sala, y solo los activos (sin `activo` cuentan, como siempre)', () => {
  const spots = [
    { id: 'a', salaId: 's1' }, { id: 'b', salaId: 's1', activo: false }, { id: 'c', salaId: 's1', activo: true }, { id: 'd', salaId: 's2' },
  ];
  assert.deepEqual(spotsActivosDeLaSala(spots, 's1').map((s) => s.id), ['a', 'c']);
  assert.deepEqual(spotsActivosDeLaSala(spots, 's3'), []);
  assert.deepEqual(spotsActivosDeLaSala(null, 's1'), []);
});

test('solo se exige elegir sitio si la sala tiene mapa y queda alguno', () => {
  const spots = [{ id: 'a' }, { id: 'b' }];
  assert.equal(pideHueco({ spots, ocupados: new Set(['a']) }), true);
  assert.equal(pideHueco({ spots, ocupados: new Set(['a', 'b']) }), false);
  assert.equal(pideHueco({ spots: [], ocupados: new Set() }), false);
  assert.equal(pideHueco(null), false);
});
