import { test } from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Stripe from 'stripe';

// Con la venta cerrada no se abre ningún pago; la entrega de lo pagado no pregunta nada. Rutas reales, base y Stripe inventados.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'https://example.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'dummy-anon-key-for-ci';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'dummy-service-role-key-for-ci';
process.env.STRIPE_SECRET_KEY = 'sk_test_prueba';
process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = 'pk_test_prueba';
// Cualquier llamada a Stripe cuenta como «se ha intentado abrir un pago».
const pagos: string[] = [];
https.request = (() => { pagos.push('red'); throw new Error('Stripe cortado en la prueba'); }) as typeof https.request;
const s = new Stripe('sk_test_prueba');
for (const api of [s.paymentIntents, s.checkout.sessions, s.customers]) {
  Object.getPrototypeOf(api).create = async () => { pagos.push('create'); throw new Error('corte'); };
}

let venta: string | null | 'ERROR' = 'ABIERTA';
let preguntas = 0;
let escrituras = 0;
const USUARIA = '11111111-1111-4111-8111-111111111111';
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = [b64({ alg: 'HS256', typ: 'JWT' }), b64({ sub: USUARIA, role: 'authenticated', aud: 'authenticated', aal: 'aal1', session_id: 's-1', email: 'alguien@example.test', exp: Math.floor(Date.now() / 1000) + 3600 }), 'firma'].join('.');
let conSesion = false;
let codigo: string | undefined;
const responder = (c: unknown, status = 200) => new Response(JSON.stringify(c), { status, headers: { 'content-type': 'application/json' } });
globalThis.fetch = (async (entrada: unknown, init: RequestInit = {}) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  if (url.pathname.startsWith('/auth/v1/user')) return responder({ id: USUARIA, email: 'alguien@example.test', email_confirmed_at: '2026-01-01T00:00:00Z', role: 'authenticated', aud: 'authenticated', factors: [] });
  if (url.pathname.startsWith('/auth/')) return responder({ keys: [] });
  const tabla = url.pathname.replace('/rest/v1/', '');
  const uno = new Headers(init.headers).get('accept')?.includes('pgrst.object');
  if (tabla === 'rpc/estado_venta_tarifa') { preguntas++; return venta === 'ERROR' ? responder({ message: 'base caída' }, 500) : responder(venta); }
  if (tabla.startsWith('rpc/')) return responder([]);
  if ((init.method ?? 'GET') !== 'GET') { escrituras++; return responder(uno ? {} : []); }
  const filas: Record<string, unknown[]> = url.search.includes('exigir') ? {} : {
    planes_tarifa: [{ nombre: 'Bono', precio: 40, tipo: 'BONO', studio_id: 'e1', activo: true, matricula: 0, es_prueba: false, periodicidad_meses: null, sesiones: 4, validez_dias: 30 }],
    studios: [{ id: 'e1', nombre: 'Prueba', slug: 'prueba', stripe_account_id: 'acct_prueba', subscription_status: 'active', plan: 'ESTUDIO', compra_publica_modo: 'LIBRE' }],
  };
  if (tabla === 'socios' && conSesion) filas.socios = [{ id: 's1', studio_id: 'e1', auth_user_id: USUARIA, email: 'alguien@example.test', nombre: 'Prueba' }];
  const f = filas[tabla] ?? [];
  return responder(uno ? f[0] ?? null : f);
}) as typeof fetch;

const RUTAS = ['@/app/api/public/checkout-embebido/route', '@/app/api/stripe/checkout/route'];
async function comprar(modulo: string, estado: typeof venta) {
  venta = estado; preguntas = 0; escrituras = 0; pagos.length = 0;
  const { POST } = await import(modulo);
  const { NextRequest } = await import('next/server');
  const res = await POST(new NextRequest('https://tentare.test/api/x', {
    method: 'POST', headers: { 'content-type': 'application/json', ...(conSesion ? { authorization: `Bearer ${TOKEN}` } : {}) },
    body: JSON.stringify({ studioId: 'e1', planId: 'p1', socioEmail: 'alguien@example.test', mayorDeEdad: true }),
  }));
  const cuerpo = (await res.json()) as { error?: string; codigo?: string };
  codigo = cuerpo.codigo;
  return { status: res.status, error: cuerpo.error ?? '' };
}

// La pregunta de la app al elegir el bono: la misma de la base, una sola vez, sin escribir ni tocar Stripe.
for (const [estado, status, cuerpo] of [
  ['ABIERTA', 200, { aLaVenta: true }],
  ['CERRADA_SIN_DECIDIR', 200, { aLaVenta: false }],
  [null, 200, { aLaVenta: false }],
  ['ERROR', 503, { error: 'No se ha podido comprobar' }],
] as const) {
  test(`venta-plan · ${estado}: ${status}`, async () => {
    venta = estado; preguntas = 0; escrituras = 0; pagos.length = 0;
    const { GET } = await import('@/app/api/public/venta-plan/route');
    const { NextRequest } = await import('next/server');
    const res = await GET(new NextRequest('https://tentare.test/api/public/venta-plan?studioId=e1&planId=p1'));
    assert.deepEqual([res.status, await res.json()], [status, cuerpo]);
    assert.deepEqual([preguntas, pagos, escrituras], [1, [], 0]);
  });
}

for (const ruta of RUTAS) {
  const nombre = ruta.split('/api/')[1]!.replace('/route', '');
  for (const estado of ['CERRADA_VISIBLE', 'CERRADA_OCULTA', 'CERRADA_SIN_DECIDIR', 'ALGO_NUEVO', null]) {
    test(`${nombre} · ${estado}: 409 sin abrir ningún pago`, async () => {
      assert.deepEqual(await comprar(ruta, estado), { status: 409, error: 'Ese plan ya no está disponible' });
      assert.deepEqual([preguntas, pagos, escrituras], [1, [], 0]);
      assert.equal(codigo, 'plan-no-disponible', 'la app sabe que tiene que quitarlo de la tienda');
    });
  }
  test(`${nombre} · no se puede preguntar: 503 sin abrir ningún pago`, async () => {
    const r = await comprar(ruta, 'ERROR');
    assert.equal(r.status, 503);
    assert.match(r.error, /no se te ha cobrado nada/i);
    assert.equal(codigo, undefined, 'no se sabe si se vende: se puede volver a probar');
    assert.deepEqual([pagos, escrituras], [[], 0]);
  });
  test(`${nombre} · ABIERTA: sigue hasta abrir el pago`, async () => {
    // Sin sesión, la puerta siguiente de un bono es confirmar el correo; con ella, se llega a abrir el pago.
    assert.match((await comprar(ruta, 'ABIERTA')).error, /confirma tu correo/i);
    assert.equal(preguntas, 1);
    conSesion = true;
    const r = await comprar(ruta, 'ABIERTA');
    conSesion = false;
    assert.ok(pagos.length > 0, `${r.status} ${r.error}`);
  });
}

test('lo ya pagado se entrega: ni el webhook ni la entrega preguntan si se vende', () => {
  for (const f of ['app/api/stripe/webhook/route.ts', 'lib/db/supabase-data-admin.ts', 'lib/billing/confirmar-cobro.ts', 'lib/inngest/conciliar-cobros.ts']) {
    assert.doesNotMatch(readFileSync(join(process.cwd(), f), 'utf8'), /estado_venta_tarifa|rechazoDeVenta/, f);
  }
});
