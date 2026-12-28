import { test } from 'node:test';
import assert from 'node:assert/strict';
import Stripe from 'stripe';

// Confirmar un 3DS de un bono que hoy es de pago único: antes de decir nada se mira en qué quedó ese pago. Nunca se
// manda a pagar otro: un intento anulado no prueba que no se cobrara por otro lado. Ruta real; base y Stripe inventados.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'https://example.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'dummy-anon-key-for-ci';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'dummy-service-role-key-for-ci';
process.env.STRIPE_SECRET_KEY = 'sk_test_prueba';

let estadoPi: string | 'CAIDO' = 'succeeded';
let estadoRecibo = 'PENDIENTE';
let tarifaCaida = false;
let escrituras = 0;
let otrasRefs: Record<string, string> = {};
let sesiones: Record<string, unknown> | 'CAIDO' = 'CAIDO';
const otrasLlamadas: string[] = [];
const proto = Object.getPrototypeOf(new Stripe('sk_test_prueba').paymentIntents) as Record<string, unknown>;
proto.retrieve = async () => {
  if (estadoPi === 'CAIDO') throw new Error('Stripe no responde');
  return { id: 'pi_1', status: estadoPi, amount: 4000, metadata: { reciboId: 'r1' }, payment_method: 'pm_1', client_secret: 'secreto' };
};
for (const m of ['create', 'cancel', 'confirm', 'update']) proto[m] = async () => { otrasLlamadas.push(m); return {}; };

Object.getPrototypeOf(new Stripe('sk_test_prueba').checkout.sessions).retrieve = async () => { if (sesiones === 'CAIDO') throw new Error('Stripe no responde'); return sesiones; };

const USUARIA = '11111111-1111-4111-8111-111111111111';
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = [b64({ alg: 'HS256', typ: 'JWT' }), b64({ sub: USUARIA, role: 'authenticated', aud: 'authenticated', aal: 'aal1', session_id: 's-1', email: 'alguien@example.test', exp: Math.floor(Date.now() / 1000) + 3600 }), 'firma'].join('.');
const responder = (c: unknown, status = 200) => new Response(JSON.stringify(c), { status, headers: { 'content-type': 'application/json' } });
globalThis.fetch = (async (entrada: unknown, init: RequestInit = {}) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  if (url.pathname.startsWith('/auth/v1/user')) return responder({ id: USUARIA, email: 'alguien@example.test', role: 'authenticated', aud: 'authenticated', factors: [] });
  if (url.pathname.startsWith('/auth/')) return responder({ keys: [] });
  const tabla = url.pathname.replace('/rest/v1/', '');
  const uno = new Headers(init.headers).get('accept')?.includes('pgrst.object');
  if (tabla.startsWith('rpc/')) return responder([]);
  if ((init.method ?? 'GET') !== 'GET') { escrituras++; return responder(uno ? {} : []); }
  if (tabla === 'planes_tarifa' && tarifaCaida) return responder({ message: 'base caída' }, 500);
  const filas: Record<string, unknown[]> = url.search.includes('exigir') ? {} : {
    recibos: [{ id: 'r1', importe: 40, importe_devuelto: 0, estado: estadoRecibo, studio_id: 'e1', socio_id: 's1', suscripcion_id: 'sus1', es_renovacion: true, confirmacion_pendiente_desde: '2027-01-01T00:00:00Z', stripe_payment_intent_id: 'pi_1', ...otrasRefs }],
    suscripciones: [{ estado: 'ACTIVA', plan_id: 'p1', bolsas: null }],
    planes_tarifa: [{ tipo: 'BONO', reparto_sesiones: [{ tipos: ['t1'], sesiones: 4 }] }],
    studios: [{ id: 'e1', stripe_account_id: 'acct_prueba' }],
    socios: [{ id: 's1', studio_id: 'e1', auth_user_id: USUARIA }],
  };
  const f = filas[tabla] ?? [];
  return responder(uno ? f[0] ?? null : f);
}) as typeof fetch;

async function confirmar(pi: typeof estadoPi, o: { recibo?: string; tarifaCaida?: boolean; otraTarjeta?: boolean } = {}) {
  estadoPi = pi; estadoRecibo = o.recibo ?? 'PENDIENTE'; tarifaCaida = !!o.tarifaCaida; escrituras = 0; otrasLlamadas.length = 0;
  const { POST } = await import('@/app/api/public/recibo/confirmar-pago/route');
  const { NextRequest } = await import('next/server');
  const res = await POST(new NextRequest('https://tentare.test/api/public/recibo/confirmar-pago', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ studioId: 'e1', reciboId: 'r1', otraTarjeta: o.otraTarjeta }),
  }));
  const c = (await res.json()) as { estado?: string; error?: string; clientSecret?: string };
  // Ningún caso inicia, cancela ni reescribe nada.
  assert.deepEqual([otrasLlamadas, escrituras, c.clientSecret], [[], 0, undefined]);
  return { status: res.status, estado: c.estado, error: c.error ?? '' };
}
const INVITA = /cómpralo de nuevo|vuelve a comprar|para tener otro/i;

for (const pi of ['succeeded', 'processing', 'requires_capture']) {
  test(`pago ya cobrado o en curso (${pi}): procesando, también si pide otra tarjeta`, async () => {
    for (const otraTarjeta of [false, true]) assert.deepEqual(await confirmar(pi, { otraTarjeta }), { status: 200, estado: 'procesando', error: '' });
  });
}
for (const pi of ['requires_action', 'requires_confirmation', 'requires_payment_method']) {
  test(`pago sin terminar (${pi}): no se confirma ni se invita a comprar otro`, async () => {
    const r = await confirmar(pi);
    assert.equal(r.status, 409);
    assert.doesNotMatch(r.error, INVITA);
    assert.match(r.error, /no lo completes ni pagues otra vez/i);
  });
}
test('pago anulado y sin otro intento: se pide comprobar, sin mandar a pagar', async () => {
  const r = await confirmar('canceled');
  assert.equal(r.status, 409);
  assert.doesNotMatch(r.error, INVITA);
  assert.match(r.error, /no confirma que no se haya cobrado/i);
});
for (const [nombre, sesion, status, texto] of [
  ['pagada', { status: 'complete', payment_status: 'paid' }, 409, /ya está cobrado/i],
  ['abierta', { status: 'open' }, 409, /pago empezado/i],
  ['sin respuesta', 'CAIDO', 503, /no vuelvas a pagar/i],
] as const) {
  test(`pago anulado, con un checkout del mismo recibo ${nombre}`, async () => {
    for (const pi of ['canceled', 'requires_action']) {
      otrasRefs = { checkout_session_id: 'cs_1' }; sesiones = sesion;
      const r = await confirmar(pi);
      otrasRefs = {};
      assert.equal(r.status, status, r.error);
      // Con el cargo aún sin anular y sin respuesta del checkout, lo incierto gana a lo pendiente.
      assert.match(r.error, texto);
      assert.doesNotMatch(r.error, INVITA);
    }
  });
}
for (const [nombre, refs] of [['SumUp en la Caja', { cobro_mostrador_pi: 'sumup:abc' }], ['tarjeta guardada en marcha', { cobro_off_session_clave: 'clave-1' }]] as const) {
  test(`${nombre}: procesando, sin invitar a nada`, async () => {
    otrasRefs = refs;
    const r = await confirmar('canceled');
    otrasRefs = {};
    assert.deepEqual(r, { status: 200, estado: 'procesando', error: '' });
  });
}
for (const [nombre, hacer] of [['Stripe no responde', () => confirmar('CAIDO')], ['no se lee la tarifa', () => confirmar('requires_action', { tarifaCaida: true })]] as const) {
  test(`sin saber (${nombre}): esperar, sin invitar a pagar`, async () => {
    const r = await hacer();
    assert.ok(r.status >= 500);
    assert.doesNotMatch(r.error, INVITA);
    assert.match(r.error, /no vuelvas a pagar/i);
  });
}
test('recibo ya cobrado: no está por confirmar y no invita a nada', async () => {
  const r = await confirmar('succeeded', { recibo: 'COBRADO' });
  assert.equal(r.status, 409);
  assert.doesNotMatch(r.error, INVITA);
});
