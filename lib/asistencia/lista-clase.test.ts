import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  contadoresDeReservas, contadoresLista, estadoFila, instructoraPuedeTocar, textosExtra, textoVinieron, vino,
  type EstadoFila,
} from './lista-clase.ts';

test('estado de la fila: los cinco casos, con los dos vocabularios', () => {
  assert.equal(estadoFila('CONFIRMADA', null), 'por-marcar');
  assert.equal(estadoFila('por-marcar'), 'por-marcar');
  assert.equal(estadoFila('ASISTIDA', 'PERSONA'), 'vino');
  assert.equal(estadoFila('asistio', 'PERSONA'), 'vino');
  assert.equal(estadoFila('ASISTIDA', 'SISTEMA'), 'vino-auto');
  assert.equal(estadoFila('asistio', 'SISTEMA'), 'vino-auto');
  assert.equal(estadoFila('NO_ASISTIO', 'PERSONA'), 'no-vino');
  assert.equal(estadoFila('no-vino', 'PERSONA'), 'no-vino');
  assert.equal(estadoFila('NO_ASISTIO', 'SISTEMA'), 'sin-comprobar');
  assert.equal(estadoFila('no-vino', 'SISTEMA'), 'sin-comprobar');
});

test('sin origen (filas de antes de guardarlo, o un servidor viejo) cuenta como una persona', () => {
  assert.equal(estadoFila('ASISTIDA', null), 'vino');
  assert.equal(estadoFila('ASISTIDA'), 'vino');
  assert.equal(estadoFila('NO_ASISTIO', null), 'no-vino');
  assert.equal(estadoFila('no-vino', undefined), 'no-vino');
});

test('sin plaza en la clase no es una fila', () => {
  for (const e of ['LISTA_ESPERA', 'CANCELADA', 'PENDIENTE_APROBACION', 'PENDIENTE_PAGO', '']) {
    assert.equal(estadoFila(e, null), null, e);
  }
});

test('contadores: «no vino» y «sin comprobar» por separado, y nada que no tenga plaza', () => {
  const c = contadoresDeReservas([
    { estado: 'CONFIRMADA' },
    { estado: 'ASISTIDA', asistenciaOrigen: 'PERSONA' },
    { estado: 'ASISTIDA', asistenciaOrigen: 'SISTEMA' },
    { estado: 'NO_ASISTIO', asistenciaOrigen: 'PERSONA' },
    { estado: 'NO_ASISTIO', asistenciaOrigen: 'SISTEMA' },
    { estado: 'NO_ASISTIO', asistenciaOrigen: 'SISTEMA' },
    { estado: 'LISTA_ESPERA' },
    { estado: 'CANCELADA' },
  ]);
  assert.deepEqual(c, { reservas: 6, vinieron: 2, porMarcar: 1, noVinieron: 1, sinComprobar: 2 });
  // Siempre cuadran: lo que no vino ni está por marcar está en una de las dos cajas.
  assert.equal(c.reservas, c.vinieron + c.porMarcar + c.noVinieron + c.sinComprobar);
});

test('el denominador incluye a quien no vino (antes «1 de 1 vino» con dos reservas)', () => {
  const c = contadoresDeReservas([{ estado: 'ASISTIDA', asistenciaOrigen: 'PERSONA' }, { estado: 'NO_ASISTIO', asistenciaOrigen: 'PERSONA' }]);
  assert.equal(textoVinieron(c, true), '1 de 2 vino');
});

test('textos: presente mientras la clase vive, pasado al terminar, con singular', () => {
  assert.equal(textoVinieron({ vinieron: 1, reservas: 3 }, false), '1 de 3 ha venido');
  assert.equal(textoVinieron({ vinieron: 2, reservas: 3 }, false), '2 de 3 han venido');
  assert.equal(textoVinieron({ vinieron: 0, reservas: 3 }, true), '0 de 3 vinieron');
  assert.equal(textoVinieron({ vinieron: 1, reservas: 1 }, true), '1 de 1 vino');
});

test('lo extra solo sale si hay', () => {
  assert.deepEqual(textosExtra({ sinComprobar: 0, noVinieron: 0 }), []);
  assert.deepEqual(textosExtra({ sinComprobar: 1, noVinieron: 0 }), ['1 sin comprobar']);
  assert.deepEqual(textosExtra({ sinComprobar: 2, noVinieron: 1 }), ['2 sin comprobar', '1 no vino']);
  assert.deepEqual(textosExtra({ sinComprobar: 0, noVinieron: 3 }), ['3 no vinieron']);
});

test('la instructora solo toca «Asistió»: nunca una falta ni un «sin comprobar»', () => {
  const todos: EstadoFila[] = ['por-marcar', 'vino', 'vino-auto', 'no-vino', 'sin-comprobar'];
  assert.deepEqual(todos.filter(instructoraPuedeTocar), ['por-marcar', 'vino', 'vino-auto']);
  assert.deepEqual(todos.filter(vino), ['vino', 'vino-auto']);
});

test('contadoresLista ignora los huecos', () => {
  assert.deepEqual(contadoresLista([null, 'vino', null]), { reservas: 1, vinieron: 1, porMarcar: 0, noVinieron: 0, sinComprobar: 0 });
});
