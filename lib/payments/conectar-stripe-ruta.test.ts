import { beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// POST /api/integrations/oauth-state de verdad (el primer paso de «Conectar» con Stripe), con su sesión, sus permisos
// y su firma de verdad. Lo simulado es la red de Supabase: cualquier otra petición, también a Stripe, hace fallar.
const falso = (codigo: string) => `data:text/javascript,${encodeURIComponent(codigo)}`;
registerHooks({
  resolve: (e, c, sig) => (e === 'stripe'
    ? { url: falso(`export default class { constructor() { throw new Error('No se usa el SDK de Stripe aquí'); } }`), shortCircuit: true }
    : sig(e, c)),
});

Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: 'http://supabase.prueba',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-de-prueba',
  SUPABASE_SERVICE_ROLE_KEY: 'servicio-de-prueba',
  OAUTH_STATE_SECRET: 'secreto-de-prueba-suficientemente-largo',
});

const base64 = (x: unknown) => Buffer.from(JSON.stringify(x)).toString('base64url');
const token = (sub: string) =>
  `${base64({ alg: 'HS256', typ: 'JWT' })}.${base64({ sub, role: 'authenticated', aal: 'aal1', email: `${sub}@prueba.test`, exp: 4102444800 })}.${base64('firma')}`;

let quien = '';
let ficha: string | null = null; // rol en el estudio; null = propietaria
let duena = 'duena';
let fuera: string[] = [];

mock.method(globalThis, 'fetch', async (entrada: string | URL | Request) => {
  const url = new URL(entrada instanceof Request ? entrada.url : entrada);
  if (url.host !== 'supabase.prueba') { fuera.push(url.href); throw new Error(`Petición fuera: ${url.host}`); }
  const exige = url.searchParams.has('exigir_doble_factor') || url.searchParams.has('studios.exigir_doble_factor');
  switch (url.pathname) {
    case '/auth/v1/user': return Response.json({ id: quien, email: `${quien}@prueba.test`, aud: 'authenticated', factors: [] });
    case '/rest/v1/rpc/factores_mfa_de': return Response.json([]);
    case '/rest/v1/sesion_activa': return Response.json([]);
    case '/rest/v1/instructores':
      return Response.json(!exige && ficha ? [{ studio_id: 'founding', rol: ficha, nombre: 'Equipo', activo: true }] : []);
    case '/rest/v1/studios':
      if (url.searchParams.get('select') === 'owner_auth_user_id') return Response.json([{ owner_auth_user_id: duena }]);
      return Response.json(!exige && !ficha ? [{ id: 'founding', nombre: 'Estudio' }] : []);
    default: throw new Error(`Petición inesperada: ${url.pathname}`);
  }
});

const { POST } = await import('../../app/api/integrations/oauth-state/route.ts');
const { NextRequest } = await import('next/server');

beforeEach(() => { quien = 'duena'; ficha = null; duena = 'duena'; fuera = []; });

async function conectar(conSesion = true) {
  return POST(new NextRequest('http://t.test/api/integrations/oauth-state', {
    method: 'POST', body: JSON.stringify({ provider: 'stripe' }),
    headers: conSesion ? { authorization: `Bearer ${token(quien)}` } : {},
  }));
}
async function rechazada(r: Response, estado: number) {
  assert.equal(r.status, estado);
  assert.equal(((await r.json()) as { state?: string }).state, undefined);
  assert.equal(r.headers.get('set-cookie'), null);
}

test('la dueña de un estudio Founding puede iniciar la conexión, sin llamar a Stripe', async () => {
  const r = await conectar();
  assert.equal(r.status, 200);
  const { state } = (await r.json()) as { state: string };
  assert.ok(state.length > 20);
  assert.match(r.headers.get('set-cookie') ?? '', /HttpOnly/i);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.deepEqual(fuera, []);
});

test('recepción no puede', async () => {
  quien = 'recepcion'; ficha = 'RECEPCION';
  await rechazada(await conectar(), 401);
});

test('una ficha con rol de propietario que no es la dueña tampoco', async () => {
  quien = 'socia'; ficha = 'PROPIETARIO';
  await rechazada(await conectar(), 403);
});

test('sin sesión no se inicia nada', async () => {
  await rechazada(await conectar(false), 401);
});
