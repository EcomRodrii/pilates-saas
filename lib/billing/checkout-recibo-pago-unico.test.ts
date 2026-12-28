import { test } from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';

// Pagar el recibo de renovación de una tarifa que hoy es de pago único cobraría sin dar nada: la base no la recarga.
// POST real de /api/stripe/checkout con base inventada y Stripe cortado en la red: ningún cobro real es posible.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'https://example.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'dummy-anon-key-for-ci';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'dummy-service-role-key-for-ci';
process.env.STRIPE_SECRET_KEY = 'sk_test_prueba';

let stripe = 0;
https.request = (() => { stripe++; throw new Error('Stripe cortado en la prueba'); }) as typeof https.request;

type Caso = { renovacion: boolean; tipo: string; reparto: unknown; bolsas: unknown };
let caso: Caso;
let escrituras = 0;
const responder = (c: unknown, status = 200) => new Response(JSON.stringify(c), { status, headers: { 'content-type': 'application/json' } });
globalThis.fetch = (async (entrada: unknown, init: RequestInit = {}) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  if (url.hostname.endsWith('stripe.com')) { stripe++; throw new Error('Stripe cortado en la prueba'); }
  const tabla = url.pathname.replace('/rest/v1/', '');
  const uno = new Headers(init.headers).get('accept')?.includes('pgrst.object');
  if (tabla.startsWith('rpc/')) return responder([]);
  if ((init.method ?? 'GET') !== 'GET') { escrituras++; return responder(uno ? {} : []); }
  const filas: Record<string, unknown[]> = {
    recibos: [{ id: 'r1', importe: 40, concepto: 'Renovación', estado: 'PENDIENTE', studio_id: 'e1', socio_id: 's1', suscripcion_id: 'sus1', es_renovacion: caso.renovacion, entrega_tipo: null }],
    suscripciones: [{ id: 'sus1', studio_id: 'e1', estado: 'ACTIVA', plan_id: 'p1', bolsas: caso.bolsas }],
    planes_tarifa: [{ id: 'p1', tipo: caso.tipo, reparto_sesiones: caso.reparto }],
    studios: [{ id: 'e1', nombre: 'Prueba', slug: 'prueba', stripe_account_id: 'acct_prueba', subscription_status: 'active', plan: 'ESTUDIO' }],
    socios: [{ id: 's1', studio_id: 'e1', email: 'alumna@example.test', nombre: 'Prueba' }],
  };
  const f = filas[tabla] ?? [];
  return responder(uno ? f[0] ?? null : f);
}) as typeof fetch;

async function pagar(c: Caso) {
  caso = c; stripe = 0; escrituras = 0;
  const { POST } = await import('@/app/api/stripe/checkout/route');
  const { NextRequest } = await import('next/server');
  const res = await POST(new NextRequest('https://tentare.test/api/stripe/checkout', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ studioId: 'e1', reciboId: 'r1' }),
  }));
  const cuerpo = (await res.json().catch(() => ({}))) as { codigo?: string; error?: string };
  return { status: res.status, codigo: cuerpo.codigo, error: cuerpo.error, stripe, escrituras };
}

const REPARTO = [{ tipos: ['t1'], sesiones: 4 }];
const BOLSAS = [{ id: 'b1', tipos: ['t1'], sesiones: 4, restantes: 0 }];

for (const [nombre, c] of [
  ['bono anterior cuya tarifa pasó a repartir', { renovacion: true, tipo: 'BONO', reparto: REPARTO, bolsas: null }],
  ['compra con bolsas propias', { renovacion: true, tipo: 'BONO', reparto: null, bolsas: BOLSAS }],
] as const) {
  test(`409 sin tocar Stripe ni escribir: ${nombre}`, async () => {
    const r = await pagar(c);
    assert.deepEqual([r.status, r.codigo, r.stripe, r.escrituras], [409, 'BONO_DE_PAGO_UNICO', 0, 0], r.error);
  });
}

for (const [nombre, c] of [
  ['cuota mensual', { renovacion: true, tipo: 'MENSUAL', reparto: null, bolsas: null }],
  ['bono normal', { renovacion: true, tipo: 'BONO', reparto: null, bolsas: null }],
  ['primera compra de un combinado (no es renovación)', { renovacion: false, tipo: 'BONO', reparto: REPARTO, bolsas: null }],
  ['clase suelta', { renovacion: false, tipo: 'PUNTUAL', reparto: null, bolsas: null }],
] as const) {
  test(`sigue hasta Stripe: ${nombre}`, async () => {
    const r = await pagar(c);
    assert.notEqual(r.codigo, 'BONO_DE_PAGO_UNICO');
    assert.ok(r.stripe > 0, `no llegó a Stripe: ${r.status} ${r.error}`);
  });
}
