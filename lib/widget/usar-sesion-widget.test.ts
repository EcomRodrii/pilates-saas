// Comportamiento del hook real de la sesión de la alumna, con React y sus dependencias de mentira (datos ficticios).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as modulo from 'node:module';
import { AuthRetryableFetchError } from '@supabase/auth-js';

type F = Record<string, unknown>;
const G = globalThis as unknown as { __f: F; window: unknown };
const falsos: Record<string, string[]> = {
  react: ['useState', 'useRef', 'useCallback', 'useEffect'],
  '@/lib/db/supabase-portal': ['supabasePortal'],
  '@/lib/student/doble-factor-portal': ['pasoDelPortal'],
  '@/lib/student/persona-dispositivo': ['personaEnElDispositivo'],
  '@/lib/student/solo-mirar': ['enMarcoSoloMirar'],
  '@/lib/student/sesion-portal-app': ['credencialesPortal'],
  '@/lib/auth/usar-reintento-sin-conexion': ['useReintentarSinConexion'],
};
(modulo as unknown as { registerHooks: (h: unknown) => void }).registerHooks({
  resolve: (e: string, c: unknown, sig: (e: string, c: unknown) => unknown) =>
    (falsos[e] ? { url: `falso:${e}`, shortCircuit: true } : sig(e, c)),
  load: (url: string, c: unknown, sig: (u: string, c: unknown) => unknown) => {
    if (!url.startsWith('falso:')) return sig(url, c);
    const source = falsos[url.slice(6)].map((n) => `export const ${n} = globalThis.__f.${n};`).join('\n');
    return { format: 'module', source, shortCircuit: true };
  },
});

// Un solo componente: estados por posición y efectos una vez.
let huecos: unknown[] = []; let i = 0; let efectos: (() => unknown)[] = []; let montado = false;
const hueco = <T,>(inicial: () => T) => { const k = i++; if (!(k in huecos)) huecos[k] = inicial(); return k; };
const mundo = {
  token: 'tk' as string | null, quien: 'ana' as string | null, error: null as unknown,
  alOir: (_e: string) => {},
};
G.window = {};
G.__f = {
  useState: (v: unknown) => { const k = hueco(() => (typeof v === 'function' ? (v as () => unknown)() : v)); return [huecos[k], (n: unknown) => { huecos[k] = typeof n === 'function' ? (n as (a: unknown) => unknown)(huecos[k]) : n; }]; },
  useRef: (v: unknown) => huecos[hueco(() => ({ current: v }))],
  useCallback: (fn: unknown) => huecos[hueco(() => fn)],
  useEffect: (fn: () => unknown) => { if (!montado) efectos.push(fn); },
  supabasePortal: { auth: {
    getSession: async () => ({ data: { session: mundo.token ? { access_token: mundo.token, user: { id: mundo.quien, email: `${mundo.quien}@example.com` } } : null }, error: mundo.error }),
    onAuthStateChange: (cb: (e: string) => void) => { mundo.alOir = cb; return { data: { subscription: { unsubscribe() {} } } }; },
  } },
  pasoDelPortal: async () => 'ok',
  personaEnElDispositivo: () => mundo.quien,
  enMarcoSoloMirar: () => false,
  credencialesPortal: {
    leer: async () => ({ estado: mundo.token ? 'lista' : 'ninguna' }),
    recuperar: async () => (G.__f.alRecuperar as () => unknown)(),
  },
  alRecuperar: () => ({ ok: false, motivo: 'sin-red' }),
  useReintentarSinConexion: () => {},
};

type Sesion = ReturnType<typeof import('./usar-sesion-widget.ts').useSesionWidget>;
const reposo = () => new Promise((r) => setTimeout(r, 5));
async function montar(slug: string) {
  const { useSesionWidget: sesionDe } = await import('./usar-sesion-widget.ts');
  huecos = []; efectos = []; montado = false;
  const ver = (): Sesion => { i = 0; return sesionDe(slug); };
  ver(); montado = true; efectos.forEach((f) => f()); await reposo();
  return ver;
}
function preparar(t: import('node:test').TestContext, respuesta: () => Response | Promise<Response>) {
  Object.assign(mundo, { token: 'tk', quien: 'ana', error: null });
  G.__f.alRecuperar = () => ({ ok: false, motivo: 'sin-red' });
  t.mock.method(globalThis, 'fetch', async () => respuesta());
}
const ficha = () => Response.json({ socioId: 's1', nombre: 'Ana' });
// Lo que la guardia usa para redirigir: solo actúa con la carga terminada.
const redirige = (s: Sesion) => !s.isLoading && (!s.autenticado || !s.socia);

test('cuenta válida al abrir: entra sin redirigir', async (t) => {
  preparar(t, ficha);
  const s = (await montar('e1'))();
  assert.equal(s.socia?.socioId, 's1'); assert.equal(redirige(s), false);
});

for (const [n, resp] of [['429', () => Response.json({}, { status: 429 })], ['503', () => Response.json({}, { status: 503 })], ['408', () => Response.json({}, { status: 408 })], ['sin red', () => { throw new TypeError('fetch failed'); }]] as const) {
  test(`perfil con ${n}: recuperando, sin redirección, y al volver entra sin re-login`, async (t) => {
    let mal = true;
    preparar(t, () => (mal ? resp() : ficha()));
    const ver = await montar(`p-${n}`);
    let s = ver();
    assert.deepEqual([s.isLoading, s.sinConexion, s.sinFicha, s.socia, redirige(s)], [true, true, false, null, false]);
    mal = false; await s.refrescar(); s = ver();
    assert.equal(s.socia?.socioId, 's1'); assert.equal(s.sinConexion, false);
  });
}

test('404 sí es «sin ficha»', async (t) => {
  preparar(t, () => Response.json({}, { status: 404 }));
  const s = (await montar('e404'))();
  assert.deepEqual([s.isLoading, s.sinFicha], [false, true]);
});

test('renovación sin red con la credencial guardada: no va al login; al recuperarse entra', async (t) => {
  preparar(t, ficha);
  Object.assign(mundo, { token: null, error: new AuthRetryableFetchError('x', 503) });
  const ver = await montar('g1');
  assert.deepEqual([ver().isLoading, ver().sinConexion, redirige(ver())], [true, true, false]);
  Object.assign(mundo, { token: 'tk', error: null }); await ver().refrescar();
  assert.equal(ver().socia?.socioId, 's1');
});

test('cambia la cuenta mientras no hay red: no se enseña la anterior', async (t) => {
  preparar(t, ficha);
  const ver = await montar('c1');
  Object.assign(mundo, { quien: 'bea', token: null, error: new AuthRetryableFetchError('x', 503) });
  await ver().refrescar();
  const s = ver();
  assert.deepEqual([s.socia, s.usuarioEmail, s.isLoading, redirige(s)], [null, null, true, false]);
});

test('cerrar sesión con una consulta en vuelo: la respuesta tardía no resucita nada', async (t) => {
  let soltar!: (r: Response) => void;
  preparar(t, () => new Promise<Response>((r) => { soltar = r; }));
  const ver = await montar('o1');
  Object.assign(mundo, { token: null, quien: null }); mundo.alOir('SIGNED_OUT'); await reposo();
  soltar(ficha()); await reposo();
  const s = ver();
  assert.deepEqual([s.socia, s.autenticado, s.isLoading], [null, false, false]);
});

test('credencial revocada (401 y la renovación rechazada): fuera', async (t) => {
  preparar(t, () => Response.json({}, { status: 401 }));
  G.__f.alRecuperar = () => ({ ok: false, motivo: 'ninguna' });
  const s = (await montar('r1'))();
  assert.deepEqual([s.socia, s.autenticado, s.isLoading], [null, false, false]);
});

const no401 = () => Response.json({}, { status: 401 });
const contarRenovaciones = () => {
  const n = { veces: 0 };
  G.__f.alRecuperar = () => { n.veces += 1; return { ok: true, token: 'tk2' }; };
  return n;
};

test('401 que persiste tras renovar: una sola renovación, también con varias instancias; al volver a ir bien se rearma', async (t) => {
  let mal = true;
  preparar(t, () => (mal ? no401() : ficha()));
  mundo.quien = 'cora';
  const n = contarRenovaciones();
  const una = await montar('x1');
  const refrescarUna = una().refrescar;
  await refrescarUna(); await refrescarUna();
  const otra = await montar('x2');
  await otra().refrescar();
  assert.equal(n.veces, 1);
  assert.equal(otra().isLoading, true);
  mal = false; await otra().refrescar();
  mal = true; await otra().refrescar();
  assert.equal(n.veces, 2);
});

test('renovación sin red ante un 401: se vuelve a intentar', async (t) => {
  preparar(t, no401);
  mundo.quien = 'dani';
  let veces = 0;
  G.__f.alRecuperar = () => { veces += 1; return { ok: false, motivo: 'sin-red' }; };
  const ver = await montar('x3');
  await ver().refrescar();
  assert.equal(veces, 2);
});

for (const [n, cambiar] of [['cierre de sesión', () => { Object.assign(mundo, { token: null, quien: null }); mundo.alOir('SIGNED_OUT'); }], ['cambio de cuenta', () => { mundo.quien = 'eva'; }]] as const) {
  test(`401 que llega tarde, tras ${n}: no renueva nada`, async (t) => {
    let soltar!: (r: Response) => void;
    preparar(t, () => new Promise<Response>((r) => { soltar = r; }));
    mundo.quien = `f-${n}`;
    const veces = contarRenovaciones();
    await montar(`y-${n}`);
    cambiar(); await reposo();
    soltar(no401()); await reposo();
    assert.equal(veces.veces, 0);
  });
}
