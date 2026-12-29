import { test } from 'node:test';
import assert from 'node:assert/strict';
import Stripe from 'stripe';

// El webhook real (clave viva) acusa los avisos de modo prueba sin procesarlos, y los LIVE siguen adelante.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'https://example.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'dummy-anon-key-for-ci';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'dummy-service-role-key-for-ci';
process.env.STRIPE_SECRET_KEY = 'sk_live_FALSA';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_plataforma_de_prueba';
process.env.STRIPE_CONNECT_WEBHOOK_SECRET = 'whsec_connect_de_prueba';

// Firmado con el secreto Connect y SIN cuenta: un aviso LIVE llega hasta el 400 de «sin cuenta», que va después
// del filtro y antes de tocar base de datos o red.
async function enviar(livemode: boolean, secreto = 'whsec_connect_de_prueba') {
  const { POST } = await import('@/app/api/stripe/webhook/route');
  const { NextRequest } = await import('next/server');
  const payload = JSON.stringify({ id: 'evt_prueba', object: 'event', type: 'charge.refunded', livemode, data: { object: {} } });
  const firma = Stripe.webhooks.generateTestHeaderString({ payload, secret: secreto });
  const res = await POST(new NextRequest('http://localhost/api/stripe/webhook', {
    method: 'POST', headers: { 'stripe-signature': firma }, body: payload,
  }));
  return { status: res.status, body: await res.json() };
}

test('un aviso LIVE pasa el filtro y sigue procesándose', async () => {
  const res = await enviar(true);
  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'Evento sin cuenta en el destino Connect');
});

test('un aviso de prueba con clave viva se acusa y no se procesa', async () => {
  assert.deepEqual(await enviar(false), { status: 200, body: { received: true } });
});

test('sin firma válida no se acusa, aunque diga que es de prueba', async () => {
  assert.equal((await enviar(false, 'whsec_otro')).status, 400);
});
