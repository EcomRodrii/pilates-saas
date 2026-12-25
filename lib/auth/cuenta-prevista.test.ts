import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { CABECERA_CUENTA_PREVISTA, esLaCuentaPrevista } from './cuenta-prevista.ts';

// El cliente de Supabase se crea al importar: sin dirección no se crea.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'https://example.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'dummy';
const { verificarUsuarioSupabase } = await import('@/lib/auth-server');

test('solo puede quitar: sin cabecera manda el token', () => {
  assert.equal(esLaCuentaPrevista(null, 'b'), true);
  assert.equal(esLaCuentaPrevista('b', 'b'), true);
  assert.equal(esLaCuentaPrevista('a', 'b'), false);
});

// La puerta de verdad (la que usan reserva, alta, cancelar, citas…), con el
// token de Berta ya validado por GoTrue.
const original = globalThis.fetch;
afterEach(() => { globalThis.fetch = original; });
let preguntas = 0;
function conTokenDeBerta(cabeceras: Record<string, string>) {
  preguntas = 0;
  globalThis.fetch = (async () => {
    preguntas += 1;
    return new Response(JSON.stringify({ id: 'auth-b', email: 'berta@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, factors: [], created_at: '2026-01-01T00:00:00Z' }),
      { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return verificarUsuarioSupabase(new NextRequest('http://localhost/api/public/reserva', { method: 'POST', headers: { authorization: 'Bearer token-b', ...cabeceras } }));
}

test('la petición de Ana con la sesión de Berta se rechaza', async () => {
  assert.equal(await conTokenDeBerta({ [CABECERA_CUENTA_PREVISTA]: 'auth-a' }), null);
  assert.equal(preguntas, 1, 'el token tenía que haberse validado: si no, el null no prueba nada');
});

test('la de Berta, y la de quien no manda cabecera, pasan', async () => {
  const berta = { userId: 'auth-b', email: 'berta@example.com' };
  assert.deepEqual(await conTokenDeBerta({ [CABECERA_CUENTA_PREVISTA]: 'auth-b' }), berta);
  assert.deepEqual(await conTokenDeBerta({}), berta);
});
