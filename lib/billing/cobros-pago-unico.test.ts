import { test } from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';

// Ningún camino de cobro puede cobrar la renovación de un bono de pago único: la base no lo recarga.
// Rutas y función reales, base inventada y Stripe cortado en la red: ningún cobro real es posible.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'https://example.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'dummy-anon-key-for-ci';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'dummy-service-role-key-for-ci';
process.env.STRIPE_SECRET_KEY = 'sk_test_prueba';

let stripe = 0;
https.request = (() => { stripe++; throw new Error('Stripe cortado en la prueba'); }) as typeof https.request;

const USUARIA = '11111111-1111-4111-8111-111111111111';
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = [b64({ alg: 'HS256', typ: 'JWT' }), b64({ sub: USUARIA, role: 'authenticated', aud: 'authenticated', aal: 'aal1', session_id: 's-1', email: 'alguien@example.test', exp: Math.floor(Date.now() / 1000) + 3600 }), 'firma'].join('.');

const REPARTO = [{ tipos: ['t1'], sesiones: 4 }];
const CASOS = {
  pagoUnico: { renovacion: true, tipo: 'BONO', reparto: REPARTO as unknown, bolsas: null as unknown },
  conBolsas: { renovacion: true, tipo: 'BONO', reparto: null, bolsas: [{ id: 'b1', tipos: ['t1'], sesiones: 4, restantes: 0 }] },
  cuota: { renovacion: true, tipo: 'MENSUAL', reparto: null, bolsas: null },
  bono: { renovacion: true, tipo: 'BONO', reparto: null, bolsas: null },
  compraCombinado: { renovacion: false, tipo: 'BONO', reparto: REPARTO, bolsas: null },
};
let caso = CASOS.cuota;
let escrituras = 0;
const responder = (c: unknown) => new Response(JSON.stringify(c), { status: 200, headers: { 'content-type': 'application/json' } });
globalThis.fetch = (async (entrada: unknown, init: RequestInit = {}) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  if (url.hostname.endsWith('stripe.com')) { stripe++; throw new Error('Stripe cortado en la prueba'); }
  if (url.pathname.startsWith('/auth/v1/user')) return responder({ id: USUARIA, email: 'alguien@example.test', role: 'authenticated', aud: 'authenticated', factors: [] });
  if (url.pathname.startsWith('/auth/')) return responder({ keys: [] });
  const tabla = url.pathname.replace('/rest/v1/', '');
  const uno = new Headers(init.headers).get('accept')?.includes('pgrst.object');
  if (tabla.startsWith('rpc/')) return responder([]);
  if ((init.method ?? 'GET') !== 'GET') { escrituras++; return responder(uno ? {} : []); }
  const plan = { id: 'p1', tipo: caso.tipo, reparto_sesiones: caso.reparto };
  const filas: Record<string, unknown[]> = url.search.includes('exigir') ? {} : {
    recibos: [{ id: 'r1', importe: 40, importe_devuelto: 0, concepto: 'Renovación', estado: 'PENDIENTE', studio_id: 'e1', socio_id: 's1', suscripcion_id: 'sus1', es_renovacion: caso.renovacion, entrega_tipo: null,
      confirmacion_pendiente_desde: '2027-01-01T00:00:00Z', stripe_payment_intent_id: 'pi_prueba', proximo_reintento: '2027-01-01', intentos_reintento: 0 }],
    suscripciones: [{ id: 'sus1', studio_id: 'e1', estado: 'ACTIVA', plan_id: 'p1', fecha_fin: '2020-01-01', bolsas: caso.bolsas, planes_tarifa: plan }],
    planes_tarifa: [plan],
    studios: [{ id: 'e1', nombre: 'Prueba', slug: 'prueba', stripe_account_id: 'acct_prueba', subscription_status: 'active', plan: 'ESTUDIO' }],
    socios: [{ id: 's1', studio_id: 'e1', auth_user_id: USUARIA, email: 'alumna@example.test', nombre: 'Prueba', stripe_customer_id: 'cus_prueba', stripe_payment_method_id: 'pm_prueba' }],
  };
  const f = filas[tabla] ?? [];
  return responder(uno ? f[0] ?? null : f);
}) as typeof fetch;

type Res = { status: number; codigo?: string; error?: string };
const peticion = async (ruta: string, body: unknown) => {
  const { NextRequest } = await import('next/server');
  return new NextRequest(`https://tentare.test${ruta}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(body) });
};
const leer = async (res: Response): Promise<Res> => {
  const c = (await res.json().catch(() => ({}))) as { codigo?: string; errorCode?: string; error?: string };
  return { status: res.status, codigo: c.codigo ?? c.errorCode, error: c.error };
};
const funcion = (via: 'AUTOMATICO' | 'STAFF') => async (): Promise<Res> => {
  const { cobrarReciboOffSession } = await import('@/lib/billing/stripe-cobros');
  const r = await cobrarReciboOffSession({ reciboId: 'r1', socioId: 's1', studioId: 'e1', via });
  return { status: r.ok ? 200 : 409, codigo: r.errorCode, error: r.error };
};
const CAMINOS: Record<string, () => Promise<Res>> = {
  'cobro diario': funcion('AUTOMATICO'),
  'tarjeta guardada a mano': funcion('STAFF'),
  'Caja (datáfono)': async () => leer(await (await import('@/app/api/pos/recibo/route')).POST(await peticion('/api/pos/recibo', { reciboId: 'r1', metodo: 'DATAFONO', intentoId: 'i1' }))),
  '3DS': async () => leer(await (await import('@/app/api/public/recibo/confirmar-pago/route')).POST(await peticion('/api/public/recibo/confirmar-pago', { studioId: 'e1', reciboId: 'r1' }))),
};
const CODIGOS = ['BONO_DE_PAGO_UNICO', 'PAGO_UNICO'];

async function intentar(camino: string, c: typeof CASOS.cuota) {
  caso = c; stripe = 0; escrituras = 0;
  return { ...(await CAMINOS[camino]()), stripe, escrituras };
}

for (const camino of Object.keys(CAMINOS)) {
  // 3DS y Caja miran antes en qué quedó el pago anterior: sus casos están en confirmar-pago-unico y pago-previo-unico.
  for (const nombre of camino === '3DS' || camino === 'Caja (datáfono)' ? [] : (['pagoUnico', 'conBolsas'] as const)) {
    test(`${camino} · ${nombre}: se rechaza sin tocar Stripe ni escribir`, async () => {
      const r = await intentar(camino, CASOS[nombre]);
      assert.ok(CODIGOS.includes(r.codigo ?? ''), `${r.status} ${r.codigo} ${r.error} stripe=${r.stripe}`);
      assert.deepEqual([r.stripe, r.escrituras], [0, 0]);
    });
  }
  for (const nombre of ['cuota', 'bono', 'compraCombinado'] as const) {
    // Caja prepara el cobro leyendo la base antes de llamar fuera: ahí basta con que no se rechace por pago único.
    test(`${camino} · ${nombre}: sigue como antes`, async () => {
      const r = await intentar(camino, CASOS[nombre]);
      assert.ok(!CODIGOS.includes(r.codigo ?? ''), r.error);
      if (camino !== 'Caja (datáfono)') assert.ok(r.stripe > 0, `no llegó a Stripe: ${r.status} ${r.codigo} ${r.error}`);
      else assert.doesNotMatch(r.error ?? '', /pago único/);
    });
  }
}
