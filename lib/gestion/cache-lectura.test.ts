import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CADUCA_MS, PREFIJO_CACHE, RECIENTE_MS, claveCache, guardarCache, leerCache, reciente, recordar, usuarioDeLaSesion, vaciarCache } from './cache-lectura.ts';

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

test('de quién es la sesión: la del panel, no la de una clienta ni lo que haya dejado otra persona', () => {
  const a = almacen();
  guardarCache(a, claveCache('u-antes', '-', 'sesion'), 1, 1);
  a.setItem('sb-portal-auth', JSON.stringify({ user: { id: 'clienta' } }));
  assert.equal(usuarioDeLaSesion(a), null);
  a.setItem('sb-example-auth-token', '{roto');
  assert.equal(usuarioDeLaSesion(a), null);
  a.setItem('sb-example-auth-token', JSON.stringify({ access_token: 't', user: { id: 'u1' } }));
  assert.equal(usuarioDeLaSesion(a), 'u1');
  assert.equal(usuarioDeLaSesion(null), null);
});

test('sin almacén o lleno, no rompe', () => {
  assert.equal(leerCache(null, 'k', 1), null);
  guardarCache(null, 'k', 1, 1);
  vaciarCache(null);
  guardarCache({ setItem: () => { throw new Error('lleno'); } }, 'k', 1, 1);
});

test('lo leído hace un momento vive en la memoria, caduca y se va con todo lo demás', () => {
  const a = almacen();
  const k = claveCache('u1', 's1', 'PROPIETARIO:cobros');
  recordar(k, { mes: 10 }, 1000);
  assert.deepEqual(reciente(k, 1000 + RECIENTE_MS), { en: 1000, datos: { mes: 10 } });
  assert.equal(reciente(k, 1001 + RECIENTE_MS), null);
  assert.equal(reciente(claveCache('u2', 's1', 'PROPIETARIO:cobros'), 2000), null, 'otra cuenta en el mismo móvil');
  assert.equal(a.m.size, 0, 'nada en el dispositivo');
  vaciarCache(null);
  assert.equal(reciente(k, 2000), null, 'también sin almacén');
});
