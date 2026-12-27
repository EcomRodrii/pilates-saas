// Sesión guardada y caducada + respuesta del servidor al renovarla, con el AuthClient real (datos ficticios).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AuthClient } from '@supabase/auth-js';
import { fetchSinCerrarPorLimite } from './refresco-sin-cerrar.ts';
import { conservarALaEspera } from '../student/sesion-portal.ts';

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
  const r = await p;
  ultima = { sesion: r.data.session, error: r.error };
  return caja.has('sesion');
}
let ultima: { sesion: unknown; error: unknown };

for (const status of [429, 408, 503]) {
  test(`renovación con ${status}: la sesión guardada se conserva`, async (t) => { assert.equal(await renovarCon(status, t), true); });
}
for (const status of [400, 401, 403]) {
  test(`renovación rechazada con ${status}: se cierra, no resucita`, async (t) => { assert.equal(await renovarCon(status, t), false); });
}

test('sesión guardada y servidor caído: getSession contesta «sin sesión», pero la app no debe darla por cerrada', async (t) => {
  assert.equal(await renovarCon(503, t), true);
  assert.equal(ultima.sesion, null);
  assert.equal(conservarALaEspera(ultima.error, 'u', 'u'), true);
  assert.equal(conservarALaEspera(ultima.error, null, 'u'), true);
  // Otra cuenta en el dispositivo, o ninguna: no se conserva lo que había en pantalla.
  assert.equal(conservarALaEspera(ultima.error, 'u', 'otra'), false);
  assert.equal(conservarALaEspera(ultima.error, 'u', null), false);
  // Cierre voluntario (sin error) y rechazo de verdad: fuera.
  assert.equal(conservarALaEspera(null, 'u', null), false);
});

test('rechazo de verdad: no se conserva nada', async (t) => {
  await renovarCon(400, t);
  assert.equal(conservarALaEspera(ultima.error, 'u', 'u'), false);
});

test('el hook pregunta antes de vaciar la sesión de la pantalla', async () => {
  const { readFileSync } = await import('node:fs');
  const hook = readFileSync('lib/widget/usar-sesion-widget.ts', 'utf8');
  const pregunta = hook.indexOf('conservarALaEspera(error');
  assert.ok(pregunta > 0 && pregunta < hook.indexOf('if (!sb?.access_token)'));
});
