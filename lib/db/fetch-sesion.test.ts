import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AuthClient } from '@supabase/auth-js';
import { crearFetchSesion } from './fetch-sesion.ts';

// La librería de verdad, con un almacén en memoria y un servidor que no contesta hasta que se le dice.
const CLAVE = 'sb-prueba';
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const sesion = (quien: string) => {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return {
    access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: quien, exp, session_id: `s-${quien}` })}.x`,
    refresh_token: `r-${quien}`, token_type: 'bearer', expires_in: 3600, expires_at: exp, user: { id: quien, aud: 'authenticated' },
  };
};

function navegador() {
  const guardado = new Map<string, string>([[CLAVE, JSON.stringify(sesion('primera'))]]);
  const pedidas: { url: string; init?: RequestInit }[] = [];
  let soltar = () => {};
  const red = new Promise<Response>((ok) => { soltar = () => ok(new Response(null, { status: 204 })); });
  const auth = new AuthClient({
    url: 'https://prueba.supabase.test/auth/v1', storageKey: CLAVE, autoRefreshToken: false, persistSession: true, detectSessionInUrl: false,
    storage: { getItem: (k) => guardado.get(k) ?? null, setItem: (k, v) => void guardado.set(k, v), removeItem: (k) => void guardado.delete(k) },
    fetch: crearFetchSesion((url, init) => { pedidas.push({ url: String(url), init }); return red; }),
  });
  return { auth, guardado, pedidas, soltar: () => soltar() };
}

const antesDe = <T>(p: Promise<T>, ms: number) =>
  Promise.race([p.then(() => true), new Promise<boolean>((ok) => setTimeout(() => ok(false), ms).unref())]);

test('con el servidor sin contestar, la sesión se va del navegador en el acto', async () => {
  const { auth, guardado, pedidas } = navegador();
  const eventos: string[] = [];
  auth.onAuthStateChange((e) => { eventos.push(e); });
  assert.equal(await antesDe(auth.signOut({ scope: 'local' }), 1000), true);
  assert.equal(guardado.has(CLAVE), false);
  assert.ok(eventos.includes('SIGNED_OUT'));
  // Y el servidor recibe el cierre, que tiene que sobrevivir a cambiar de página.
  assert.deepEqual(pedidas.map((p) => p.url), ['https://prueba.supabase.test/auth/v1/logout?scope=local']);
  assert.equal(pedidas[0].init?.keepalive, true);
});

test('la respuesta que llega tarde no borra la sesión de quien entró después', async () => {
  const { auth, guardado, soltar } = navegador();
  assert.equal(await antesDe(auth.signOut({ scope: 'local' }), 1000), true);
  guardado.set(CLAVE, JSON.stringify(sesion('segunda')));
  soltar();
  await new Promise((ok) => setTimeout(ok, 20));
  assert.equal((await auth.getSession()).data.session?.user.id, 'segunda');
});

test('sin red no se queda ningún error suelto', async () => {
  const r = await crearFetchSesion(async () => { throw new TypeError('sin red'); })('https://x.test/auth/v1/logout?scope=local', { method: 'POST' });
  assert.equal(r.status, 204);
});

test('cerrar las de otros dispositivos, y todo lo demás, espera su respuesta de verdad', async () => {
  const falla = crearFetchSesion(async (_u, init) => new Response(JSON.stringify({ keepalive: init?.keepalive ?? null }), { status: 500 }));
  for (const ruta of ['/auth/v1/logout?scope=others', '/auth/v1/logout?scope=global', '/auth/v1/token?grant_type=password', '/rest/v1/socios?select=id']) {
    const r = await falla(`https://x.test${ruta}`, { method: 'POST' });
    assert.equal(r.status, 500, ruta);
    assert.deepEqual(await r.json(), { keepalive: null }, ruta);
  }
});

test('los dos clientes del navegador lo usan', () => {
  for (const f of ['supabase.ts', 'supabase-portal.ts']) {
    assert.match(readFileSync(new URL(f, import.meta.url), 'utf8'), /fetch: crearFetchSesion\(\)/, f);
  }
});
