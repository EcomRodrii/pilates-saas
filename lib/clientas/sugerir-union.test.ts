import test from 'node:test';
import assert from 'node:assert/strict';
import { claveDeNombre, conPosibleFicha, sugerirUniones } from './sugerir-union.ts';

test('la clave ignora tildes, mayúsculas, espacios y «(pendiente)»', () => {
  assert.equal(claveDeNombre({ id: '1', nombre: 'Nuria  Blázquez (pendiente)' }), 'nuria blazquez');
});
test('mismo nombre completo y única candidata: seguridad alta', () => {
  const r = sugerirUniones([{ id: 'n', nombre: 'Nuria Blazquez' }], [{ id: 'a', nombre: 'Nuria Blázquez' }, { id: 'b', nombre: 'Ana' }]);
  assert.deepEqual(r, [{ nuevaId: 'n', destinoId: 'a', seguridad: 'alta' }]);
});
test('«Amanda (pendiente)» dentro de «Amanda García Piqueras»: media', () => {
  const r = sugerirUniones([{ id: 'n', nombre: 'Amanda García Piqueras' }], [{ id: 'a', nombre: 'Amanda (pendiente)' }]);
  assert.equal(r[0].seguridad, 'media');
  assert.equal(r[0].destinoId, 'a');
});
test('dos candidatas posibles: no se sugiere ninguna', () => {
  const r = sugerirUniones([{ id: 'n', nombre: 'Beatriz Andreu' }], [{ id: 'a', nombre: 'Beatriz (pendiente)' }, { id: 'b', nombre: 'Beatriz (pendiente)' }]);
  assert.deepEqual(r, [{ nuevaId: 'n', destinoId: null, seguridad: 'ninguna' }]);
});
test('sin parecido: ninguna', () => {
  assert.equal(sugerirUniones([{ id: 'n', nombre: 'Danae', apellidos: 'Martínez' }], [{ id: 'a', nombre: 'Ana' }])[0].destinoId, null);
});

test('sin ninguna ficha que pueda ser ella, no se avisa', () => {
  const nueva = [{ id: 'n', nombre: 'Marta', apellidos: 'Soler' }];
  assert.deepEqual(conPosibleFicha(nueva, []), []);
  assert.deepEqual(conPosibleFicha(nueva, [{ id: 'c', nombre: 'Lucía Pérez' }]), []);
});

test('si una ficha sin correo comparte nombre o apellido, se avisa (aunque haya dos iguales)', () => {
  const nueva = [{ id: 'n', nombre: 'Marta', apellidos: 'Soler' }];
  assert.equal(conPosibleFicha(nueva, [{ id: 'c', nombre: 'MARTA' }]).length, 1);
  assert.equal(conPosibleFicha(nueva, [{ id: 'c', nombre: 'M.', apellidos: 'Solér' }]).length, 1);
  assert.equal(conPosibleFicha(nueva, [{ id: 'a', nombre: 'Marta' }, { id: 'b', nombre: 'Marta' }]).length, 1);
});
