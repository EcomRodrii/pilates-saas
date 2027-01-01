import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claveTelefono, esToken, proponerFicha, sinMigracion } from './acceso-ficha-reglas.ts';

const ficha = (id: string, nombre: string, telefono: string | null = null) => ({ id, nombre, apellidos: '', telefono });

test('propone por enlace, móvil o nombre; con dos candidatas no propone ninguna', () => {
  const fichas = [ficha('1', 'Ana Ruiz', '+34 600 111 222'), ficha('2', 'Ana Ruiz'), ficha('3', 'Eva Gil', '600333444')];
  assert.deepEqual(proponerFicha({ id: 's', nombre: 'Ana Ruiz', socioId: '2' }, fichas), { socioId: '2', coincide: 'invitacion' });
  assert.deepEqual(proponerFicha({ id: 's', nombre: 'Ana Ruiz', telefono: '600 111 222' }, fichas), { socioId: '1', coincide: 'telefono' });
  assert.deepEqual(proponerFicha({ id: 's', nombre: 'Ana Ruiz' }, fichas), { socioId: null, coincide: null });
  assert.deepEqual(proponerFicha({ id: 's', nombre: 'eva  gil' }, fichas), { socioId: '3', coincide: 'nombre' });
  // Dos con el mismo móvil (familia): ni se mira el nombre.
  const familia = [ficha('4', 'Leo Paz', '600999888'), ficha('5', 'Nil Paz', '600999888')];
  assert.deepEqual(proponerFicha({ id: 's', nombre: 'Leo Paz', telefono: '600999888' }, familia), { socioId: null, coincide: null });
  // Una invitación a una ficha que ya no está libre no se propone.
  assert.equal(proponerFicha({ id: 's', nombre: 'Zoe', socioId: '9' }, fichas).socioId, null);
});

test('un móvil corto no identifica a nadie, y solo cuenta un token con su forma', () => {
  assert.equal(claveTelefono('12345678'), '');
  assert.equal(claveTelefono('+34 600-111-222'), '600111222');
  assert.equal(esToken('a'.repeat(43)), true);
  for (const malo of ['a'.repeat(42), 'a'.repeat(44), `${'a'.repeat(42)}%`, 5, null]) assert.equal(esToken(malo), false);
});

test('solo «no existe la tabla o la función» apaga la función', () => {
  for (const code of ['42P01', '42883', 'PGRST202', 'PGRST205']) assert.equal(sinMigracion({ code }), true);
  for (const e of [{ code: '42501' }, { code: '23505' }, {}, null, undefined]) assert.equal(sinMigracion(e), false);
});
