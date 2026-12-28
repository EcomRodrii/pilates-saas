import { test } from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import Stripe from 'stripe';

// Antes de decir «cómpralo de nuevo» (o «véndele uno nuevo») hay que mirar el pago anterior del recibo. Rutas reales;
// base y Stripe inventados. Ningún caso crea, cancela, caduca ni reescribe nada, y repetir contesta lo mismo.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'https://example.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'dummy-anon-key-for-ci';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'dummy-service-role-key-for-ci';
process.env.STRIPE_SECRET_KEY = 'sk_test_prueba';
https.request = (() => { throw new Error('Stripe cortado en la prueba'); }) as typeof https.request;

let objeto: Record<string, unknown> | 'CAIDO' = 'CAIDO';
let porId: Record<string, Record<string, unknown> | 'CAIDO'> = {};
const otras: string[] = [];
const s = new Stripe('sk_test_prueba');
for (const api of [s.paymentIntents, s.checkout.sessions]) {
  const proto = Object.getPrototypeOf(api) as Record<string, unknown>;
  proto.retrieve = async (id: string) => { const o = porId[id] ?? objeto; if (o === 'CAIDO') throw new Error('Stripe no responde'); return o; };
  for (const m of ['create', 'cancel', 'confirm', 'update', 'expire']) proto[m] = async () => { otras.push(m); return {}; };
}

const USUARIA = '11111111-1111-4111-8111-111111111111';
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = [b64({ alg: 'HS256', typ: 'JWT' }), b64({ sub: USUARIA, role: 'authenticated', aud: 'authenticated', aal: 'aal1', session_id: 's-1', email: 'alguien@example.test', exp: Math.floor(Date.now() / 1000) + 3600 }), 'firma'].join('.');
let refs: Record<string, string> = {};
let escrituras = 0;
const responder = (c: unknown) => new Response(JSON.stringify(c), { status: 200, headers: { 'content-type': 'application/json' } });
globalThis.fetch = (async (entrada: unknown, init: RequestInit = {}) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  if (url.pathname.startsWith('/auth/v1/user')) return responder({ id: USUARIA, email: 'alguien@example.test', role: 'authenticated', aud: 'authenticated', factors: [] });
  if (url.pathname.startsWith('/auth/')) return responder({ keys: [] });
  const tabla = url.pathname.replace('/rest/v1/', '');
  const uno = new Headers(init.headers).get('accept')?.includes('pgrst.object');
  if (tabla.startsWith('rpc/')) return responder([]);
  if ((init.method ?? 'GET') !== 'GET') { escrituras++; return responder(uno ? {} : []); }
  const filas: Record<string, unknown[]> = url.search.includes('exigir') ? {} : {
    recibos: [{ id: 'r1', importe: 40, importe_devuelto: 0, concepto: 'Renovación', estado: 'PENDIENTE', studio_id: 'e1', socio_id: 's1', suscripcion_id: 'sus1', es_renovacion: true, ...refs }],
    suscripciones: [{ estado: 'ACTIVA', plan_id: 'p1', bolsas: null }],
    planes_tarifa: [{ tipo: 'BONO', reparto_sesiones: [{ tipos: ['t1'], sesiones: 4 }] }],
    studios: [{ id: 'e1', nombre: 'Prueba', slug: 'prueba', stripe_account_id: 'acct_prueba', subscription_status: 'active', plan: 'ESTUDIO' }],
    socios: [{ id: 's1', studio_id: 'e1', auth_user_id: USUARIA, email: 'alumna@example.test', nombre: 'Prueba' }],
  };
  const f = filas[tabla] ?? [];
  return responder(uno ? f[0] ?? null : f);
}) as typeof fetch;

const RUTAS = {
  checkout: ['@/app/api/stripe/checkout/route', { studioId: 'e1', reciboId: 'r1' }],
  Caja: ['@/app/api/pos/recibo/route', { reciboId: 'r1', metodo: 'DATAFONO', intentoId: 'i1' }],
} as const;
// Sin un pago vivo: se pide comprobar, sin mandar a pagar ni vender otro.
const COMPROBAR = /no confirma que no se haya cobrado: compruébalo/i;
const OTRO_PAGO = /cómpralo de nuevo|véndele uno nuevo|para tener otro/i;

async function pedir(ruta: keyof typeof RUTAS) {
  const [modulo, body] = RUTAS[ruta];
  const { POST } = await import(modulo);
  const { NextRequest } = await import('next/server');
  const res = await POST(new NextRequest('https://tentare.test/api/x', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(body) }));
  const c = (await res.json()) as { error?: string; codigo?: string; url?: string; clientSecret?: string };
  return { status: res.status, codigo: c.codigo, error: c.error ?? '', entrega: c.url ?? c.clientSecret };
}

type Caso = [nombre: string, refs: Record<string, string>, objeto: typeof objeto, status: number, texto: RegExp, varios?: typeof porId];
const sesion = (status: string, payment_status = 'unpaid') => ({ status, payment_status });
const CASOS: Caso[] = [
  ['sin pago anterior', {}, 'CAIDO', 409, COMPROBAR],
  ['sesión caducada', { checkout_session_id: 'cs_1' }, sesion('expired'), 409, COMPROBAR],
  ['cargo anulado', { stripe_payment_intent_id: 'pi_1' }, { status: 'canceled' }, 409, COMPROBAR],
  ['sesión pagada', { checkout_session_id: 'cs_1' }, sesion('complete', 'paid'), 409, /ya está cobrado|ya hay un pago cobrado/i],
  ['cargo cobrado', { stripe_payment_intent_id: 'pi_1' }, { status: 'succeeded' }, 409, /ya está cobrado|ya hay un pago cobrado/i],
  ['cobro de Caja cobrado', { cobro_mostrador_pi: 'pi_2' }, { status: 'succeeded' }, 409, /ya está cobrado|ya hay un pago cobrado/i],
  ['sesión abierta', { checkout_session_id: 'cs_1' }, sesion('open'), 409, /pago empezado/i],
  ['cargo en proceso', { stripe_payment_intent_id: 'pi_1' }, { status: 'processing' }, 409, /pago empezado/i],
  ['cargo sin terminar', { stripe_payment_intent_id: 'pi_1' }, { status: 'requires_payment_method' }, 409, /pago empezado/i],
  ['Stripe no responde', { checkout_session_id: 'cs_1' }, 'CAIDO', 503, /no hemos podido comprobar/i],
  ['referencia que no se reconoce', { stripe_payment_intent_id: 'otra_1' }, 'CAIDO', 503, /no hemos podido comprobar/i],
  // Varios intentos en el mismo recibo: pagado gana a incierto, e incierto a pendiente.
  ['cargo anulado y sesión pagada', { stripe_payment_intent_id: 'pi_1', checkout_session_id: 'cs_1' }, 'CAIDO', 409, /ya está cobrado|ya hay un pago cobrado/i, { pi_1: { status: 'canceled' }, cs_1: sesion('complete', 'paid') }],
  ['cargo anulado y sesión abierta', { stripe_payment_intent_id: 'pi_1', checkout_session_id: 'cs_1' }, 'CAIDO', 409, /pago empezado/i, { pi_1: { status: 'canceled' }, cs_1: sesion('open') }],
  ['cargo anulado y sesión sin respuesta', { stripe_payment_intent_id: 'pi_1', checkout_session_id: 'cs_1' }, 'CAIDO', 503, /no hemos podido comprobar/i, { pi_1: { status: 'canceled' } }],
  ['sesión sin respuesta y cobro de Caja pagado', { checkout_session_id: 'cs_1', cobro_mostrador_pi: 'pi_2' }, 'CAIDO', 409, /ya está cobrado|ya hay un pago cobrado/i, { pi_2: { status: 'succeeded' } }],
  ['cargo anulado y SumUp sin conexión', { stripe_payment_intent_id: 'pi_1', cobro_mostrador_pi: 'sumup:abc' }, 'CAIDO', 503, /no hemos podido comprobar/i, { pi_1: { status: 'canceled' } }],
];

for (const ruta of Object.keys(RUTAS) as (keyof typeof RUTAS)[]) {
  for (const [nombre, r, o, status, texto, varios = {}] of CASOS) {
    test(`${ruta} · ${nombre}`, async () => {
      refs = r; objeto = o; porId = varios; escrituras = 0; otras.length = 0;
      const primera = await pedir(ruta);
      assert.equal(primera.status, status, primera.error);
      assert.match(primera.error, texto);
      assert.doesNotMatch(primera.error, OTRO_PAGO);
      assert.equal(primera.codigo, texto === COMPROBAR ? 'BONO_DE_PAGO_UNICO' : 'PAGO_PREVIO_SIN_RESOLVER');
      assert.deepEqual(await pedir(ruta), primera);
      assert.deepEqual([otras, escrituras, primera.entrega], [[], 0, undefined]);
    });
  }
}

test('Caja · tarjeta guardada en marcha, con el cargo anterior anulado', async () => {
  refs = { cobro_off_session_clave: 'clave-1', stripe_payment_intent_id: 'pi_1' }; porId = {}; objeto = { status: 'canceled' };
  const r = await pedir('Caja');
  assert.deepEqual([r.status, r.codigo], [409, 'PAGO_PREVIO_SIN_RESOLVER']);
  assert.match(r.error, /pago empezado/i);
});
