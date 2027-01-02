import { after, mock, test } from 'node:test';
import assert from 'node:assert/strict';

Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: 'http://supabase.prueba',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-de-prueba',
  SUPABASE_SERVICE_ROLE_KEY: 'servicio-de-prueba',
});

mock.method(globalThis, 'fetch', async (entrada: string | URL | Request) => {
  const url = new URL(entrada instanceof Request ? entrada.url : entrada);
  switch (url.pathname) {
    case '/rest/v1/rpc/factores_mfa_de': return Response.json([]);
    case '/rest/v1/sesion_activa': return Response.json(null);
    case '/rest/v1/instructores': return Response.json([]);
    case '/rest/v1/studios': return Response.json(url.searchParams.has('exigir_doble_factor') ? [] : [{ id: 'studio-b', nombre: 'Estudio B' }]);
    default: throw new Error(`Petición inesperada: ${url.pathname}`);
  }
});

const { supabase } = await import('../db/supabase.ts');
const { resolverSesionStaffConPaso } = await import('../auth-server.ts');
const { NextRequest } = await import('next/server');
const sub = 'auth-b';
const user = { id: sub, email: 'b@example.com', factors: [] };
let rapido = true;
let llamadasLentas = 0;
mock.method(supabase.auth, 'getClaims', async () => rapido
  ? { data: { claims: { sub, role: 'authenticated', email: user.email } }, error: null }
  : { data: null, error: new Error('usar camino lento') });
mock.method(supabase.auth, 'getUser', async () => {
  llamadasLentas++;
  return { data: { user }, error: null };
});
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
const token = `${b64({ alg: 'HS256' })}.${b64({ sub, aal: 'aal1', exp: 4102444800 })}.firma`;
after(() => mock.restoreAll());

test('staff compara la cuenta prevista en ambos caminos', async () => {
  for (const prevista of ['auth-a', sub, undefined]) {
    const resultados = [];
    for (const modo of [true, false]) {
      rapido = modo;
      const antes = llamadasLentas;
      const headers: Record<string, string> = { authorization: `Bearer ${token}` };
      if (prevista) headers['x-cuenta-prevista'] = prevista;
      const resultado = await resolverSesionStaffConPaso(new NextRequest('http://tentare.prueba/api/x', { headers }));
      assert.equal(llamadasLentas - antes, modo ? 0 : 1);
      resultados.push(resultado?.sesion.studioId ?? null);
    }
    assert.deepEqual(resultados, prevista === 'auth-a' ? [null, null] : ['studio-b', 'studio-b']);
  }
});
