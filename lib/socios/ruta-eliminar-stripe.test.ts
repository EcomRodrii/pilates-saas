// La ruta real `POST /api/socios/eliminar` con el SDK real de Stripe: se intercepta solo su capa HTTP (y `fetch` para
// la base de datos y el acceso). Lo que se comprueba es lo que viaja a Stripe: `stripeAccount` va como opción
// (cabecera `Stripe-Account`), nunca como parámetro, que Stripe rechaza y dejaba el cliente sin borrar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Stripe from 'stripe';

process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'https://example.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'dummy-anon-key-for-ci';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'dummy-service-role-key-for-ci';
process.env.STRIPE_SECRET_KEY = 'sk_test_prueba';

const USUARIA = '11111111-1111-4111-8111-111111111111';
const ESTUDIO = 'estudio-prueba';
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = [b64({ alg: 'HS256', typ: 'JWT' }), b64({ sub: USUARIA, role: 'authenticated', aud: 'authenticated', aal: 'aal1', session_id: 'sesion-1', email: 'duena@estudio-prueba.es', exp: Math.floor(Date.now() / 1000) + 3600 }), 'firma'].join('.');

type Peticion = { metodo: string; ruta: string; cabeceras: Record<string, unknown>; cuerpo: string };
const aStripe: Peticion[] = [];
const clienteHttp = Object.getPrototypeOf(Stripe.createNodeHttpClient()) as { makeRequest: (...a: unknown[]) => Promise<unknown> };
clienteHttp.makeRequest = async (_host, _port, ruta, metodo, cabeceras, cuerpo) => {
  aStripe.push({ metodo: String(metodo), ruta: String(ruta), cabeceras: cabeceras as Record<string, unknown>, cuerpo: String(cuerpo ?? '') });
  return { getStatusCode: () => 200, getHeaders: () => ({}), getRawResponse: () => ({}), toJSON: async () => ({ id: "cus_prueba", object: "customer", deleted: true }) };
};

let guardado: unknown;
const responder = (cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status: 200, headers: { 'content-type': 'application/json' } });

function filas(tabla: string, q: URLSearchParams): unknown[] {
  switch (tabla) {
    case 'studios': return q.get('exigir_doble_factor') ? [] : [{ id: ESTUDIO, nombre: 'Estudio de prueba', stripe_account_id: 'acct_estudio' }];
    case 'socios': return [{ id: 'socia-1', studio_id: ESTUDIO, borrado_en: '2027-01-01T00:00:00Z', auth_user_id: null, stripe_customer_id: null }];
    case 'supresiones': return [{ terceros_pendientes: [{ tercero: 'stripe_customer', ref: 'cus_prueba', cuenta: 'acct_estudio', motivo: 'x', en: '2027-01-01T00:00:00Z' }] }];
    default: return [];
  }
}

globalThis.fetch = (async (entrada: unknown, init: RequestInit = {}) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  assert.equal(url.hostname, new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname, `petición no prevista a ${url.hostname}`);
  if (url.pathname.startsWith('/auth/v1/user')) return responder({ id: USUARIA, email: 'duena@estudio-prueba.es', role: 'authenticated', aud: 'authenticated', factors: [] });
  if (url.pathname.startsWith('/auth/')) return responder({ keys: [] });
  if (url.pathname.startsWith('/rest/v1/rpc/')) return responder([]);
  const tabla = url.pathname.replace('/rest/v1/', '');
  if (tabla === 'supresiones' && init.method === 'PATCH') { guardado = JSON.parse(String(init.body)); return responder([]); }
  const r = filas(tabla, url.searchParams);
  // `maybeSingle`/`single` piden un objeto, no una lista.
  return responder(new Headers(init.headers).get('accept')?.includes('pgrst.object') ? r[0] : r);
}) as typeof fetch;

test('borrar el cliente de Stripe: la cuenta del estudio viaja como cabecera y no queda nada pendiente', async () => {
  const { POST } = await import('@/app/api/socios/eliminar/route');
  const { NextRequest } = await import('next/server');
  const res = await POST(new NextRequest('https://tentare.test/api/socios/eliminar', {
    method: 'POST',
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ socioId: 'socia-1' }),
  }));
  const cuerpo = await res.json();
  assert.equal(res.status, 200, JSON.stringify(cuerpo));
  assert.equal(cuerpo.completa, true, JSON.stringify(cuerpo));
  assert.equal(aStripe.length, 1);
  assert.equal(aStripe[0].metodo, 'DELETE');
  assert.equal(aStripe[0].ruta, '/v1/customers/cus_prueba');
  assert.equal(aStripe[0].cabeceras['Stripe-Account'], 'acct_estudio');
  assert.deepEqual(guardado, { terceros_pendientes: [] });
});
