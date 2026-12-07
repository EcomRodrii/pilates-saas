import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ids, interpretarMensaje, cuandoCorto, textos } from './dialogo.ts';

const texto = (body: string) => ({ id: 'wamid.1', from: '34612345678', type: 'text', text: { body } });
const boton = (id: string) => ({ id: 'wamid.2', from: '34612345678', type: 'interactive', interactive: { type: 'button_reply', button_reply: { id, title: 'x' } } });
const lista = (id: string) => ({ id: 'wamid.3', from: '34612345678', type: 'interactive', interactive: { type: 'list_reply', list_reply: { id, title: 'x' } } });

test('un texto que habla de cancelar lleva a la lista de clases a cancelar, con o sin tildes', () => {
  assert.deepEqual(interpretarMensaje(texto('Hola, no voy a poder ir a mi clase de mañana. ¿Me ayudas a cancelarla?')), { tipo: 'listar-cancelables' });
  assert.deepEqual(interpretarMensaje(texto('QUIERO ANULAR')), { tipo: 'listar-cancelables' });
  assert.deepEqual(interpretarMensaje(texto('no podré ir')), { tipo: 'listar-cancelables' });
});

test('un texto que habla de reservar lleva a la lista de clases con plaza', () => {
  assert.deepEqual(interpretarMensaje(texto('Quiero reservar una clase')), { tipo: 'listar-reservables' });
  assert.deepEqual(interpretarMensaje(texto('apúntame a la de las 18')), { tipo: 'listar-reservables' });
});

test('cancelar gana a reservar si el texto dice las dos cosas: nunca se adivina una acción que escribe al revés', () => {
  assert.deepEqual(interpretarMensaje(texto('cancelar y reservar otra')), { tipo: 'listar-cancelables' });
});

test('lo que no se entiende enseña el menú y no ejecuta nada', () => {
  assert.deepEqual(interpretarMensaje(texto('hola')), { tipo: 'menu' });
  assert.deepEqual(interpretarMensaje(texto('')), { tipo: 'menu' });
  assert.deepEqual(interpretarMensaje({ id: 'x', from: '1', type: 'image' }), { tipo: 'menu' });
  assert.deepEqual(interpretarMensaje({ id: 'x', from: '1', type: 'text' }), { tipo: 'menu' });
});

test('los botones y las filas de lista llevan su acción en el id, ida y vuelta', () => {
  assert.deepEqual(interpretarMensaje(boton(ids.menu)), { tipo: 'menu' });
  assert.deepEqual(interpretarMensaje(boton(ids.listarCancelables)), { tipo: 'listar-cancelables' });
  assert.deepEqual(interpretarMensaje(boton(ids.listarReservables)), { tipo: 'listar-reservables' });
  assert.deepEqual(interpretarMensaje(boton(ids.mantener)), { tipo: 'mantener' });
  assert.deepEqual(interpretarMensaje(boton(ids.cancelarEjecutar('res-abc_1'))), { tipo: 'cancelar-ejecutar', reservaId: 'res-abc_1' });
  assert.deepEqual(interpretarMensaje(lista(ids.cancelarConfirmar('res-abc_1'))), { tipo: 'cancelar-confirmar', reservaId: 'res-abc_1' });
  assert.deepEqual(interpretarMensaje(lista(ids.reservar('ses-9'))), { tipo: 'reservar', sesionId: 'ses-9' });
});

test('un id de botón raro, vacío o con caracteres que no genera Tentare no ejecuta nada: cae al menú', () => {
  assert.deepEqual(interpretarMensaje(boton('c2:')), { tipo: 'menu' });
  assert.deepEqual(interpretarMensaje(boton("c2:x'; drop table reservas;--")), { tipo: 'menu' });
  assert.deepEqual(interpretarMensaje(boton('c2:' + 'a'.repeat(200))), { tipo: 'menu' });
  assert.deepEqual(interpretarMensaje(boton('zzz')), { tipo: 'menu' });
  assert.deepEqual(interpretarMensaje({ id: 'x', from: '1', type: 'interactive', interactive: { type: 'button_reply' } }), { tipo: 'menu' });
});

test('cancelar dos veces seguidas no es una sola acción: el borrado va tras la confirmación, nunca en el primer toque', () => {
  // Pedir cancelar (lista o texto) NUNCA es cancelar-ejecutar: solo el botón «Sí, cancelar» lo es.
  assert.notEqual(interpretarMensaje(texto('cancelar')).tipo, 'cancelar-ejecutar');
  assert.notEqual(interpretarMensaje(lista(ids.cancelarConfirmar('r1'))).tipo, 'cancelar-ejecutar');
});

test('la hora de la clase sale en hora de Madrid, no en la del servidor (UTC)', () => {
  // 17:00 UTC en octubre = 19:00 en Madrid (horario de verano).
  assert.match(cuandoCorto('2026-10-13T17:00:00Z'), /19:00$/);
  // Y en invierno, 17:00 UTC = 18:00.
  assert.match(cuandoCorto('2026-12-15T17:00:00Z'), /18:00$/);
});

test('los textos no prometen lo que no pasa: tardía sin devolución lo dice, con devolución también', () => {
  const c = { sesionId: 's', nombre: 'Pilates Reformer', inicioISO: '2026-10-13T16:00:00Z' };
  assert.match(textos.cancelada(c, { tardia: true, bonoDevuelto: false }), /no se devuelve/);
  assert.match(textos.cancelada(c, { tardia: false, bonoDevuelto: true }), /devuelto la sesión/);
  assert.doesNotMatch(textos.cancelada(c, { tardia: false, bonoDevuelto: false }), /devuelt|devuelve/);
});
