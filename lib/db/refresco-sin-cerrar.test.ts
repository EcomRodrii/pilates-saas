// Sesión guardada y caducada + respuesta del servidor al renovarla, con el AuthClient real (datos ficticios).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AuthClient } from '@supabase/auth-js';
import { fetchSinCerrarPorLimite } from './refresco-sin-cerrar.ts';

async function renovarCon(status: number, t: import('node:test').TestContext) {
  const caja = new Map([['sesion', JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_at: 1, token_type: 'bearer', user: { id: 'u' } })]]);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ msg: 'x' }, { status }));
  const auth = new AuthClient({
    url: 'https://example.supabase.co/auth/v1', storageKey: 'sesion', autoRefreshToken: false, detectSessionInUrl: false,
    storage: { getItem: (k) => caja.get(k) ?? null, setItem: (k, v) => { caja.set(k, v); }, removeItem: (k) => { caja.delete(k); } },
    fetch: fetchSinCerrarPorLimite,
  });
  // El cliente reintenta con esperas lo que considera pasajero: se adelanta el reloj en vez de esperar.
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  let fin = false;
  const p = auth.getSession().finally(() => { fin = true; });
  while (!fin) { await new Promise((r) => setImmediate(r)); t.mock.timers.tick(5_000); }
  await p;
  return caja.has('sesion');
}

for (const status of [429, 408, 503]) {
  test(`renovación con ${status}: la sesión guardada se conserva`, async (t) => { assert.equal(await renovarCon(status, t), true); });
}
for (const status of [400, 401, 403]) {
  test(`renovación rechazada con ${status}: se cierra, no resucita`, async (t) => { assert.equal(await renovarCon(status, t), false); });
}
