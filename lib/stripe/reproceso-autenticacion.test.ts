import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  supabaseCronStripeConnectAutorizado,
  vercelCronStripeConnectAutorizado,
} from './reproceso-autenticacion.ts';

test('Vercel Cron valida su propio Bearer sin depender de secretos de otras tareas', () => {
  assert.equal(vercelCronStripeConnectAutorizado('Bearer vercel', 'vercel'), true);
  assert.equal(vercelCronStripeConnectAutorizado('Bearer supabase', 'vercel'), false);
  assert.equal(vercelCronStripeConnectAutorizado('Bearer vercel', ''), false);
  assert.equal(vercelCronStripeConnectAutorizado(null, 'vercel'), false);
});

test('los disparadores internos Stripe Connect validan SUPABASE_CRON_SECRET', () => {
  assert.equal(supabaseCronStripeConnectAutorizado('Bearer supabase', 'supabase'), true);
  assert.equal(supabaseCronStripeConnectAutorizado('Bearer vercel', 'supabase'), false);
  assert.equal(supabaseCronStripeConnectAutorizado('Bearer supabase', ''), false);
  assert.equal(supabaseCronStripeConnectAutorizado(null, 'supabase'), false);
});
