import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leerPeticionClientes } from './clientes-reglas.ts';

test('la búsqueda no puede colar filtros ni comodines', () => {
  assert.deepEqual(leerPeticionClientes({ q: ' Ada  García ' }), { tipo: 'lista', palabras: ['Ada', 'García'] });
  assert.deepEqual(leerPeticionClientes({ q: '%_),id.eq.(x' }), { tipo: 'lista', palabras: ['id.eq.', 'x'] });
  assert.deepEqual(leerPeticionClientes({}), { tipo: 'lista', palabras: [] });
  assert.deepEqual(leerPeticionClientes({ id: 'so-1' }), { tipo: 'ficha', id: 'so-1' });
  assert.equal(leerPeticionClientes({ id: 'a b' }), null);
  assert.equal(leerPeticionClientes({ q: 5 }), null);
});
