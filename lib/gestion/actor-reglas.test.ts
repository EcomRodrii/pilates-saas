import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accionPermitida, capacidadesDe, equipoPuedeTocarClase, noVinoYaPuede, tipoDeActor, ACCIONES_LISTA, type AccionLista } from './actor-reglas.ts';
import type { EstadoFila } from '../asistencia/lista-clase.ts';

const FILAS: EstadoFila[] = ['por-marcar', 'vino', 'vino-auto', 'no-vino', 'sin-comprobar'];

function permitidas(actor: 'instructora' | 'equipo', fila: EstadoFila): AccionLista[] {
  return ACCIONES_LISTA.filter((a) => accionPermitida(actor, a, fila));
}

test('cada rol cae en su actor: la instructora nunca es equipo', () => {
  assert.equal(tipoDeActor('INSTRUCTOR'), 'instructora');
  for (const rol of ['PROPIETARIO', 'MANAGER', 'RECEPCION'] as const) assert.equal(tipoDeActor(rol), 'equipo');
});

test('capacidades: la gerencia no ve dinero, la instructora no tiene panel ni «no vino», recepción en modo llegadas', () => {
  assert.deepEqual(capacidadesDe('PROPIETARIO'), { equipo: true, noVino: true, clientes: true, verDinero: true, abrirPanel: true, llegadas: false, negocio: true, personal: true });
  assert.deepEqual(capacidadesDe('MANAGER'), { equipo: true, noVino: true, clientes: true, verDinero: false, abrirPanel: true, llegadas: false, negocio: false, personal: true });
  assert.deepEqual(capacidadesDe('RECEPCION'), { equipo: true, noVino: true, clientes: true, verDinero: true, abrirPanel: true, llegadas: true, negocio: false, personal: false });
  assert.deepEqual(capacidadesDe('INSTRUCTOR'), { equipo: false, noVino: false, clientes: false, verDinero: false, abrirPanel: false, llegadas: false, negocio: false, personal: false });
});

test('instructora: solo «Asistió» y deshacerlo; una falta no la toca', () => {
  assert.deepEqual(permitidas('instructora', 'por-marcar'), ['asistio']);
  assert.deepEqual(permitidas('instructora', 'vino'), ['deshacer']);
  assert.deepEqual(permitidas('instructora', 'vino-auto'), ['deshacer']);
  assert.deepEqual(permitidas('instructora', 'no-vino'), []);
  assert.deepEqual(permitidas('instructora', 'sin-comprobar'), []);
});

test('equipo: marca «no vino», lo quita y corrige una falta marcándola como venida', () => {
  assert.deepEqual(permitidas('equipo', 'por-marcar'), ['asistio', 'no-vino']);
  assert.deepEqual(permitidas('equipo', 'vino'), ['deshacer']);
  assert.deepEqual(permitidas('equipo', 'vino-auto'), ['deshacer']);
  assert.deepEqual(permitidas('equipo', 'no-vino'), ['asistio', 'quitar-no-vino']);
  assert.deepEqual(permitidas('equipo', 'sin-comprobar'), ['asistio', 'quitar-no-vino']);
});

test('ninguna acción pasa de «Asistió» a «no vino» de golpe: primero se deshace', () => {
  for (const actor of ['instructora', 'equipo'] as const) {
    assert.equal(accionPermitida(actor, 'no-vino', 'vino'), false);
    assert.equal(accionPermitida(actor, 'no-vino', 'vino-auto'), false);
  }
  // Y nadie hace nada desde una fila sin estado de lista.
  for (const fila of FILAS) assert.ok(permitidas('equipo', fila).length > 0);
});

test('el equipo corrige desde que abre la lista, sin cierre, y nunca en una cancelada', () => {
  const clase = { inicio: '2026-12-21T10:00:00Z', fin: '2026-12-21T11:00:00Z', cancelada: false };
  const ms = (iso: string) => Date.parse(iso);
  assert.equal(equipoPuedeTocarClase(clase, ms('2026-12-14T10:00:00Z')), false, 'una semana antes, no');
  assert.equal(equipoPuedeTocarClase(clase, ms('2026-12-21T10:05:00Z')), true);
  assert.equal(equipoPuedeTocarClase(clase, ms('2026-12-28T10:00:00Z')), true, 'una semana después, sí: corregir');
  assert.equal(equipoPuedeTocarClase({ ...clase, cancelada: true }, ms('2026-12-21T10:05:00Z')), false);
});

test('«No vino» no se puede marcar antes de que empiece la clase, aunque la lista ya esté abierta', () => {
  const clase = { inicio: '2026-12-21T10:00:00Z', fin: '2026-12-21T11:00:00Z', cancelada: false };
  const ms = (iso: string) => Date.parse(iso);
  assert.equal(equipoPuedeTocarClase(clase, ms('2026-12-21T09:30:00Z')), true, 'la lista ya está abierta');
  assert.equal(noVinoYaPuede(clase, ms('2026-12-21T09:30:00Z')), false);
  assert.equal(noVinoYaPuede(clase, ms('2026-12-21T09:59:59Z')), false);
  assert.equal(noVinoYaPuede(clase, ms('2026-12-21T10:00:00Z')), true);
  assert.equal(noVinoYaPuede(clase, ms('2026-12-22T10:00:00Z')), true);
});
