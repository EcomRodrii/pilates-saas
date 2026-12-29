import test from 'node:test';
import assert from 'node:assert/strict';
import { comprobarAlcanceSerie, comprobarReservas, SIN_COMPROBAR_ALCANCE, type FilaDeSerie, type LectorDeReservas, type LectorDeSesiones } from './series-alcance.ts';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `ses-${String(i).padStart(4, '0')}`);
const fila = (id: string, extra: Partial<FilaDeSerie> = {}): FilaDeSerie => ({ id, inicio: '2027-01-04T09:00:00+00:00', cancelada: false, ...extra });
function lector(enLaBase: string[], falla?: 'origen' | 'pagina'): LectorDeSesiones {
  const error = { message: 'sin red' };
  return {
    origen: async (id) => falla === 'origen' ? { data: null, error } : { data: { id, serie_id: 'serie-1', inicio: '2027-01-04T09:00:00+00:00' }, error: null },
    pagina: async (_s, _d, a, b) => falla === 'pagina' ? { data: null, error } : { data: enLaBase.slice(a, b + 1).map((id) => fila(id)), error: null },
  };
}

test('el panel enseñaba 34 y la base cambiaría 138: se bloquea y se dicen los dos números', async () => {
  const r = await comprobarAlcanceSerie(lector(ids(138)), 'ses-0000', ids(34));
  assert.equal(r.ok, false);
  assert.ok(!r.ok && r.enLaBase === 138 && r.error.includes('138 clases') && r.error.includes('salían 34'));
});

test('el mismo conjunto, en otro orden, se deja guardar; también con más de una página', async () => {
  assert.deepEqual(await comprobarAlcanceSerie(lector(ids(34)), 'ses-0000', ids(34).reverse()), { ok: true });
  assert.deepEqual(await comprobarAlcanceSerie(lector(ids(2345)), 'ses-0000', ids(2345)), { ok: true });
});

test('mismo número pero otras clases, o de más en el panel: se bloquea', async () => {
  assert.equal((await comprobarAlcanceSerie(lector(ids(34)), 'ses-0000', [...ids(33), 'ses-otra'])).ok, false);
  assert.equal((await comprobarAlcanceSerie(lector(ids(30)), 'ses-0000', ids(34))).ok, false);
});

test('si no se puede leer, no se guarda', async () => {
  for (const falla of ['origen', 'pagina'] as const) {
    assert.deepEqual(await comprobarAlcanceSerie(lector(ids(34), falla), 'ses-0000', ids(34)), { ok: false, error: SIN_COMPROBAR_ALCANCE });
  }
});

// Como en studio-context: al cancelar solo cuentan las vigentes y sin empezar.
const cancelar = { accion: 'cancelado' as const, cuenta: (f: FilaDeSerie) => !f.cancelada && f.inicio > '2027-01-01' };
const conFilas = (filas: FilaDeSerie[]): LectorDeSesiones => ({ ...lector([]), pagina: async (_s, _d, a, b) => ({ data: filas.slice(a, b + 1), error: null }) });

test('cancelar: las canceladas y las ya empezadas no cuentan', async () => {
  const filas = [...ids(34).map((id) => fila(id)), fila('ses-anulada', { cancelada: true }), fila('ses-dada', { inicio: '2026-12-01T09:00:00+00:00' })];
  assert.deepEqual(await comprobarAlcanceSerie(conFilas(filas), 'ses-0000', ids(34), cancelar), { ok: true });
});

test('cancelar: 138 vigentes en la base y 34 confirmadas se bloquea', async () => {
  const r = await comprobarAlcanceSerie(conFilas(ids(138).map((id) => fila(id))), 'ses-0000', ids(34), cancelar);
  assert.ok(!r.ok && r.enLaBase === 138 && r.error.startsWith('No se ha cancelado nada') && r.error.includes('salían 34'));
});

test('cancelar: una clase anulada mientras tanto se nota aunque el total sea el mismo', async () => {
  const filas = [...ids(33).map((id) => fila(id)), fila('ses-0033', { cancelada: true }), fila('ses-nueva')];
  assert.equal((await comprobarAlcanceSerie(conFilas(filas), 'ses-0000', ids(34), cancelar)).ok, false);
});

const reservasEnBase = (enLaBase: string[]): LectorDeReservas => async (sesiones, a, b) => ({
  data: sesiones.includes('ses-0000') ? enLaBase.slice(a, b + 1).map((id) => ({ id })) : [], error: null,
});

test('reservas: las mismas dejan cancelar, aunque las clases vayan en varios trozos', async () => {
  assert.deepEqual(await comprobarReservas(reservasEnBase(['r1', 'r2']), ids(250), ['r2', 'r1'], 'cancelado'), { ok: true });
});

test('reservas: una nueva, una anulada u otra por otra bloquean', async () => {
  for (const [base, vistas] of [[['r1', 'r2'], ['r1']], [['r1'], ['r1', 'r2']], [['r1', 'r3'], ['r1', 'r2']]]) {
    assert.equal((await comprobarReservas(reservasEnBase(base), ids(34), vistas, 'cancelado')).ok, false);
  }
});

test('reservas: si no se pueden leer, no se cancela', async () => {
  const sinRed: LectorDeReservas = async () => ({ data: null, error: { message: 'sin red' } });
  assert.deepEqual(await comprobarReservas(sinRed, ids(2), [], 'cancelado'), { ok: false, error: SIN_COMPROBAR_ALCANCE });
});
