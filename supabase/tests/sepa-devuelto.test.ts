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
let marcadorRoto = false;
const fetchReal = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (marcadorRoto && init?.method === 'PATCH' && url.includes('/webhook_events')) return new Response('{"message":"caído"}', { status: 500 });
  if (!url.includes('api.resend.com')) return fetchReal(input, init);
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
    data: { object: { id: disputa, object: 'dispute', status: 'lost', created: Math.floor(Date.now() / 1000), charge: `ch_${disputa}`, payment_intent: `pi_${disputa}`, amount: 2900, currency: 'eur', metadata: {} } },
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

test('I-079: dos entregas a la vez mandan un solo correo y ninguna sin terminar recibe 200', async () => {
  const disputa = `dp_${sufijo}_c`;
  const enviados = correos.length;
  const [a, b] = [`evt_sepa_${sufijo}_c1`, `evt_sepa_${sufijo}_c2`];
  const primera = await Promise.all([avisar('charge.dispute.created', disputa, a), avisar('charge.dispute.closed', disputa, b)]);
  assert.ok(primera.includes(200) && primera.every((s) => s === 200 || s === 500), String(primera));
  assert.equal(await avisar('charge.dispute.created', disputa, a), 200);
  assert.equal(await avisar('charge.dispute.closed', disputa, b), 200);
  assert.equal(correos.length, enviados + 1);
});

test('I-079: un marcador ocupado y sin completar contesta 500, el del evento y el del aviso', async () => {
  const disputa = `dp_${sufijo}_d`;
  const eventoId = `evt_sepa_${sufijo}_d`;
  const enviados = correos.length;
  for (const id of [`billing:${eventoId}`, `billing:sepa-devuelto:${disputa}`]) {
    const { error } = await admin.from('webhook_events').insert({ id, tipo: 'prueba', estado: 'procesando' });
    assert.ok(!error, error?.message);
    assert.equal(await avisar('charge.dispute.created', disputa, eventoId), 500, id);
    await admin.from('webhook_events').delete().in('id', [id, `billing:${eventoId}`]);
  }
  assert.equal(correos.length, enviados);
});

test('I-079: si el marcador no se puede guardar no hay 200; pasada la ventana queda para conciliar sin reenviar', async () => {
  const disputa = `dp_${sufijo}_e`;
  const eventoId = `evt_sepa_${sufijo}_e`;
  const clave = `billing:sepa-devuelto:${disputa}`;
  marcadorRoto = true;
  assert.equal(await avisar('charge.dispute.created', disputa, eventoId), 500);
  marcadorRoto = false;
  const enviados = correos.length;
  // Un día después, con la reclamación ya caducada.
  const ayer = new Date(Date.now() - 25 * 3600_000).toISOString();
  const { error } = await admin.from('webhook_events').update({ recibido_en: ayer, reclamado_en: ayer }).eq('id', clave);
  assert.ok(!error, error?.message);
  assert.equal(await avisar('charge.dispute.closed', disputa), 200);
  assert.equal(correos.length, enviados);
  const { data } = await admin.from('webhook_events').select('estado, tipo').eq('id', clave).single();
  assert.deepEqual(data, { estado: 'fallido', tipo: 'sepa-devuelto-conciliar' });
});
