import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AuthClient, AuthRefreshDiscardedError } from '@supabase/auth-js';
import { leerGuardada, noContesta } from './sesion-guardada.ts';

// Con la librería de verdad y dos «pestañas» sobre el mismo almacén: lo que falla aquí es cómo se entiende lo que ella
// contesta, y un doble de `getSession` diría lo que quisiéramos.

const CLAVE = 'sb-prueba-auth-token';
const usuario = { id: 'u-1', aud: 'authenticated', email: 'cloe@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const sesion = (n: number, caducaEn: number) => ({
  access_token: `t-${n}`, refresh_token: `r-${n}`, token_type: 'bearer', expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + caducaEn, user: usuario,
});
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json' } });

/** El almacén del navegador, que comparten todas las pestañas. */
function dispositivo(guardada: unknown) {
  const datos = new Map([[CLAVE, JSON.stringify(guardada)]]);
  const storage = {
    getItem: (k: string) => datos.get(k) ?? null,
    setItem: (k: string, v: string) => { datos.set(k, v); },
    removeItem: (k: string) => { datos.delete(k); },
  };
  const pestana = (renovar: () => Response | Promise<Response>) => new AuthClient({
    url: 'https://auth.prueba', storageKey: CLAVE, storage, autoRefreshToken: false, persistSession: true, detectSessionInUrl: false,
    fetch: async () => renovar(),
  });
  return { pestana, guardada: () => JSON.parse(datos.get(CLAVE) ?? 'null') as { refresh_token: string } | null, datos };
}

test('otra pestaña renueva a la vez: se queda con la sesión que ella guardó, no con «no hay»', async () => {
  const d = dispositivo(sesion(1, -60));
  const auth = d.pestana(() => {
    // Mientras esta espera la suya, la otra ya ha guardado la nueva.
    d.datos.set(CLAVE, JSON.stringify(sesion(2, 3600)));
    return json(sesion(3, 3600));
  });
  // Lo que contesta la librería, tal cual: parece que no hay sesión. (Si deja de pasar, esto sobra.)
  const otra = dispositivo(sesion(1, -60));
  const crudo = await otra.pestana(() => { otra.datos.set(CLAVE, JSON.stringify(sesion(2, 3600))); return json(sesion(3, 3600)); }).getSession();
  assert.equal(crudo.data.session, null);
  assert.equal(crudo.error?.name, 'AuthRefreshDiscardedError');

  const leida = await leerGuardada(auth);
  assert.ok(leida && leida !== 'no-se-sabe');
  assert.equal(leida.refresh_token, 'r-2');
  assert.equal(d.guardada()?.refresh_token, 'r-2');
});

test('el servidor rechaza esta renovación cuando otra pestaña ya guardó la suya: vale la de la otra', async () => {
  for (const [status, code] of [[429, 'over_request_rate_limit'], [400, 'refresh_token_not_found']] as const) {
    const d = dispositivo(sesion(1, -60));
    const auth = d.pestana(() => { d.datos.set(CLAVE, JSON.stringify(sesion(2, 3600))); return json({ code, message: 'no' }, status); });
    const leida = await leerGuardada(auth);
    assert.ok(leida && leida !== 'no-se-sabe', `con un ${status}`);
    assert.equal(leida.refresh_token, 'r-2');
  }
});

test('si no paran de cambiarla, no se sabe: ni se da por cerrada ni se queda dando vueltas', async () => {
  const d = dispositivo(sesion(1, -60));
  let n = 1;
  const auth = d.pestana(() => { d.datos.set(CLAVE, JSON.stringify(sesion(++n, -60))); return json(sesion(99, 3600)); });
  assert.equal(await leerGuardada(auth), 'no-se-sabe');
  assert.equal(d.guardada()?.refresh_token, `r-${n}`);
  assert.equal(n, 4);
});

test('si otra pestaña cierra la sesión mientras esta renueva, no hay sesión', async () => {
  const d = dispositivo(sesion(1, -60));
  const auth = d.pestana(() => { d.datos.delete(CLAVE); return json(sesion(3, 3600)); });
  assert.equal(await leerGuardada(auth), null);
  assert.equal(d.guardada(), null);
});

test('sin red, o con auth caído, no se sabe: la sesión sigue guardada', async (t) => {
  t.mock.method(console, 'error', () => {}); // la librería apunta cada intento
  for (const contestar of [() => { throw new TypeError('Failed to fetch'); }, () => json({ message: 'caído' }, 503)]) {
    const d = dispositivo(sesion(1, -60));
    // Se rinde a los ~30 s de reintentos: se le quita la espera, no los intentos.
    const auth = d.pestana(contestar);
    const espera = globalThis.setTimeout;
    globalThis.setTimeout = ((f: () => void) => espera(f, 0)) as typeof setTimeout;
    const ahora = Date.now;
    let reloj = ahora();
    Date.now = () => (reloj += 1_000);
    try { assert.equal(await leerGuardada(auth), 'no-se-sabe'); } finally { globalThis.setTimeout = espera; Date.now = ahora; }
    assert.equal(d.guardada()?.refresh_token, 'r-1');
  }
});

test('una sesión revocada de verdad es que no hay', async () => {
  const d = dispositivo(sesion(1, -60));
  const auth = d.pestana(() => json({ code: 'refresh_token_not_found', message: 'Invalid Refresh Token' }, 400));
  assert.equal(await leerGuardada(auth), null);
  assert.equal(d.guardada(), null);
});

test('sin nada guardado no hay sesión, y con una vigente no se pregunta a nadie', async () => {
  const sin = dispositivo(null);
  assert.equal(await leerGuardada(sin.pestana(() => { throw new Error('no debía preguntar'); })), null);
  const con = dispositivo(sesion(1, 3600));
  const leida = await leerGuardada(con.pestana(() => { throw new Error('no debía preguntar'); }));
  assert.ok(leida && leida !== 'no-se-sabe' && leida.refresh_token === 'r-1');
});

test('quién es, según auth: solo una negativa clara es «nadie»', () => {
  assert.equal(noContesta({ status: 429 }), true);
  assert.equal(noContesta({ status: 500 }), true);
  assert.equal(noContesta(new AuthRefreshDiscardedError()), true);
  for (const status of [400, 401, 403]) assert.equal(noContesta({ status }), false);
  assert.equal(noContesta(null), false);
});
