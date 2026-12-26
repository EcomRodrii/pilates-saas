import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cambiosDeCliente, camposTocados, leerGuardarCliente, leerPeticionClientes } from './clientes-reglas.ts';

test('la búsqueda no puede colar filtros ni comodines', () => {
  assert.deepEqual(leerPeticionClientes({ q: ' Ada  García ' }), { tipo: 'lista', palabras: ['Ada', 'García'] });
  assert.deepEqual(leerPeticionClientes({ q: '%_),id.eq.(x' }), { tipo: 'lista', palabras: ['id.eq.', 'x'] });
  assert.deepEqual(leerPeticionClientes({}), { tipo: 'lista', palabras: [] });
  assert.deepEqual(leerPeticionClientes({ id: 'so-1' }), { tipo: 'ficha', id: 'so-1' });
  assert.equal(leerPeticionClientes({ id: 'a b' }), null);
  assert.equal(leerPeticionClientes({ q: 5 }), null);
});

test('lo que se guarda llega limpio, y sin correo es NULL', () => {
  const id = 'soc-mabc123-1-x9y8z';
  assert.deepEqual(leerGuardarCliente({ accion: 'crear', id, nombre: '  Ada ', apellidos: 'García  Ruiz', email: ' ', telefono: '' }), {
    accion: 'crear', id, mayorDeEdad: false, datos: { nombre: 'Ada', apellidos: 'García Ruiz', email: null, telefono: null },
  });
  assert.equal((leerGuardarCliente({ accion: 'editar', id: 's1', nombre: 'Ada', email: 'ada@example.com' }) as { datos: { email: string } }).datos.email, 'ada@example.com');
  // Sin nombre, con un id que no es de alta, con algo que no es texto o demasiado largo: no se guarda a medias.
  for (const malo of [{ nombre: ' ' }, { id: 'otra-cosa' }, { telefono: 600 }, { nombre: 'a'.repeat(81) }, { accion: 'borrar' }]) {
    assert.equal(leerGuardarCliente({ accion: 'crear', id, nombre: 'Ada', apellidos: 'G', ...malo }), null, JSON.stringify(malo).slice(0, 40));
  }
});

test('al editar viaja solo lo que se ha tocado, y lo que no viene se queda como esté', () => {
  const alAbrir = { nombre: 'Ada', apellidos: 'García', email: 'ada@example.com', telefono: '' };
  assert.deepEqual(camposTocados(alAbrir, alAbrir), {});
  assert.deepEqual(camposTocados(alAbrir, { ...alAbrir, telefono: '600', email: '' }), { telefono: '600', email: '' });
  assert.deepEqual(leerGuardarCliente({ accion: 'editar', id: 's1', telefono: '600' }), { accion: 'editar', id: 's1', datos: { telefono: '600' } });
  assert.deepEqual(leerGuardarCliente({ accion: 'editar', id: 's1', email: '' }), { accion: 'editar', id: 's1', datos: { email: null } });
  assert.equal(leerGuardarCliente({ accion: 'editar', id: 's1', nombre: ' ' }), null);
  assert.deepEqual(cambiosDeCliente({ nombre: 'Ada', apellidos: null, email: 'nuevo@example.com', telefono: null }, { telefono: '600' }), { telefono: '600' });
});

test('se escribe solo lo que cambia, y cambiar el correo suelta la cuenta de antes', () => {
  const antes = { nombre: 'Ada', apellidos: null, email: 'Ada@Example.com', telefono: null };
  const igual = { nombre: 'Ada', apellidos: '', email: 'Ada@Example.com', telefono: null };
  assert.deepEqual(cambiosDeCliente(antes, igual), {});
  assert.deepEqual(cambiosDeCliente(antes, { ...igual, telefono: '600' }), { telefono: '600' });
  assert.deepEqual(cambiosDeCliente(antes, { ...igual, email: 'otra@example.com' }), { email: 'otra@example.com', auth_user_id: null });
  assert.deepEqual(cambiosDeCliente(antes, { ...igual, email: null }), { email: null, auth_user_id: null });
  // El mismo correo con otras mayúsculas es la misma persona.
  assert.deepEqual(cambiosDeCliente(antes, { ...igual, email: 'ada@example.com' }), { email: 'ada@example.com' });
});
