// I-079: un recibo SEPA devuelto después de cobrado, por el webhook REAL, con firma real y Postgres de verdad (job
// `calidad-rls`). Stripe y el correo son falsos. Las formas de Stripe (disputa sobre un cargo sepa_debit ya
// `succeeded`) se comprobaron aparte en una sandbox con el método de prueba `pm_sepaDebit_disputed_at`.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import Stripe from 'stripe';
import { NextRequest } from 'next/server';
import { clienteAdminLocal, crearStudioConPropietaria, limpiarFixtures, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';

const SECRETO = 'whsec_prueba_local';
Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: process.env.SUPABASE_LOCAL_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.SUPABASE_LOCAL_ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY,
  STRIPE_SECRET_KEY: 'sk_test_sin_red',
  STRIPE_BILLING_WEBHOOK_SECRET: SECRETO,
  RESEND_API_KEY: 're_prueba_sin_red',
});

const molde = new Stripe('sk_test_sin_red');
const parchear = (recurso: object, metodos: Record<string, unknown>) => Object.assign(Object.getPrototypeOf(recurso), metodos);
const sufijo = `${process.pid}-${Date.now()}`;
const CLIENTE = `cus_sepa_${sufijo}`;
parchear(molde.charges, { retrieve: async () => ({ customer: CLIENTE, payment_method_details: { type: 'sepa_debit' } }) });
// La rama de packs mira también el pago de toda disputa perdida: aquí no es un pack.
parchear(molde.paymentIntents, { retrieve: async () => ({ metadata: {} }) });
parchear(molde.invoicePayments, { list: async () => ({ data: [{ invoice: `in_sepa_${sufijo}` }] }) });

// El correo: se anota y no sale. El resto de `fetch` (Supabase local) pasa tal cual.
const correos: { subject: string; to: string[]; html: string }[] = [];
let correoCaido = false;
const fetchReal = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  if (!String(input instanceof Request ? input.url : input).includes('api.resend.com')) return fetchReal(input, init);
  if (correoCaido) return new Response(JSON.stringify({ name: 'application_error', message: 'caído' }), { status: 500 });
  correos.push(JSON.parse(String(init?.body)));
  return new Response(JSON.stringify({ id: 'correo' }), { status: 200, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;

const admin = clienteAdminLocal();
const fixtures: StudioFixture[] = [];
let POST: (req: NextRequest) => Promise<Response>;
let studioId = '';
let n = 0;

before(async () => {
  ({ POST } = await import('../../app/api/billing/webhook/route.ts'));
  const f = await crearStudioConPropietaria(admin); fixtures.push(f); studioId = f.studioId;
  const { error } = await admin.from('studios').update({
    plan: 'BASE', subscription_status: 'active', subscription_id: `sub_sepa_${sufijo}`, stripe_customer_id: CLIENTE,
  }).eq('id', studioId);
  assert.ok(!error, error?.message);
});
after(async () => { globalThis.fetch = fetchReal; await limpiarFixtures(admin, fixtures); });

async function avisar(tipo: string, disputa: string, eventoId = `evt_sepa_${sufijo}_${n++}`) {
  const cuerpo = JSON.stringify({
    id: eventoId, object: 'event', type: tipo, created: Math.floor(Date.now() / 1000),
    data: { object: { id: disputa, object: 'dispute', status: 'lost', charge: `ch_${disputa}`, payment_intent: `pi_${disputa}`, amount: 2900, currency: 'eur', metadata: {} } },
  });
  const res = await POST(new NextRequest('http://localhost/api/billing/webhook', {
    method: 'POST', body: cuerpo,
    headers: { 'stripe-signature': molde.webhooks.generateTestHeaderString({ payload: cuerpo, secret: SECRETO }) },
  }));
  return res.status;
}

async function fila() {
  const { data, error } = await admin.from('studios')
    .select('plan, subscription_status, subscription_id, current_period_end, subscription_evento_en, addons').eq('id', studioId).single();
  assert.ok(!error, error?.message);
  return data;
}

test('I-079: recibo SEPA devuelto → un aviso a soporte, una sola vez, y el estudio queda igual', async () => {
  const antes = await fila();
  const disputa = `dp_${sufijo}_a`;
  const eventoId = `evt_sepa_${sufijo}_repetido`;
  assert.equal(await avisar('charge.dispute.created', disputa, eventoId), 200);
  assert.equal(await avisar('charge.dispute.created', disputa, eventoId), 200);
  assert.equal(await avisar('charge.dispute.closed', disputa), 200);
  assert.equal(correos.length, 1);
  assert.deepEqual(correos[0].to, ['soporte@tentare.app']);
  assert.match(correos[0].html, new RegExp(studioId));
  assert.deepEqual(await fila(), antes);
});

test('I-079: si el correo no sale, Stripe recibe 500 y el reintento sí avisa', async () => {
  const disputa = `dp_${sufijo}_b`;
  const eventoId = `evt_sepa_${sufijo}_caido`;
  const enviados = correos.length;
  correoCaido = true;
  assert.equal(await avisar('charge.dispute.created', disputa, eventoId), 500);
  correoCaido = false;
  assert.equal(await avisar('charge.dispute.created', disputa, eventoId), 200);
  assert.equal(correos.length, enviados + 1);
});
