import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CADUCA_MS, PREFIJO_CACHE, claveCache, guardarCache, leerCache, vaciarCache } from './cache-lectura.ts';

function almacen() {
  const m = new Map<string, string>();
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() { return m.size; },
  };
}

test('la clave separa persona y sede: otra cuenta u otra sede no leen lo de antes', () => {
  const a = almacen();
  guardarCache(a, claveCache('u1', 's1', 'agenda'), { n: 1 }, 1000);
  assert.deepEqual(leerCache(a, claveCache('u1', 's1', 'agenda'), 2000), { en: 1000, datos: { n: 1 } });
  assert.equal(leerCache(a, claveCache('u2', 's1', 'agenda'), 2000), null);
  assert.equal(leerCache(a, claveCache('u1', 's2', 'agenda'), 2000), null);
});

test('lo caducado, lo roto o lo del futuro no se enseña y se limpia', () => {
  const a = almacen();
  const k = claveCache('u1', 's1', 'agenda');
  guardarCache(a, k, [1], 0);
  assert.equal(leerCache(a, k, CADUCA_MS + 1), null);
  assert.equal(a.m.has(k), false);
  a.setItem(k, '{no es json');
  assert.equal(leerCache(a, k, 1), null);
  guardarCache(a, k, [1], 10 * 60_000);
  assert.equal(leerCache(a, k, 0), null, 'un reloj que fue hacia atrás no da por buena una copia «futura»');
});

test('vaciar borra solo lo de Manager, de todas las personas y sedes', () => {
  const a = almacen();
  guardarCache(a, claveCache('u1', 's1', 'agenda'), 1, 1);
  guardarCache(a, claveCache('u2', 's2', 'hoy'), 2, 1);
  a.setItem('sb-auth-token', 'x');
  vaciarCache(a);
  assert.deepEqual([...a.m.keys()], ['sb-auth-token']);
  assert.ok(PREFIJO_CACHE.startsWith('tentare-manager:'));
});

test('sin almacén o lleno, no rompe', () => {
  assert.equal(leerCache(null, 'k', 1), null);
  guardarCache(null, 'k', 1, 1);
  vaciarCache(null);
  guardarCache({ setItem: () => { throw new Error('lleno'); } }, 'k', 1, 1);
});
