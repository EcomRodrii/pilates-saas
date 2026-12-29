import test from 'node:test';
import assert from 'node:assert/strict';
import { comprobarAlcanceSerie, SIN_COMPROBAR_ALCANCE, type LectorDeSesiones } from './series-alcance.ts';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `ses-${String(i).padStart(4, '0')}`);
function lector(enLaBase: string[], falla?: 'origen' | 'pagina'): LectorDeSesiones {
  const error = { message: 'sin red' };
  return {
    origen: async (id) => falla === 'origen' ? { data: null, error } : { data: { id, serie_id: 'serie-1', inicio: '2027-01-04T09:00:00+00:00' }, error: null },
    pagina: async (_s, _d, a, b) => falla === 'pagina' ? { data: null, error } : { data: enLaBase.slice(a, b + 1).map((id) => ({ id })), error: null },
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
