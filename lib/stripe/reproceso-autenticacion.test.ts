import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cronStripeConnectAutorizado } from './reproceso-autenticacion.ts';

test('Vercel Cron solo autoriza si el bearer coincide con ambos secretos', () => {
  assert.equal(cronStripeConnectAutorizado('Bearer secreto-compartido', 'secreto-compartido', 'secreto-compartido'), true);
  assert.equal(cronStripeConnectAutorizado('Bearer secreto-equivocado', 'secreto-compartido', 'secreto-compartido'), false);
  assert.equal(cronStripeConnectAutorizado('Bearer secreto-supabase', 'secreto-supabase', 'secreto-vercel'), false);
  assert.equal(cronStripeConnectAutorizado('Bearer secreto', '', 'secreto'), false);
  assert.equal(cronStripeConnectAutorizado('Bearer secreto', 'secreto', ''), false);
  assert.equal(cronStripeConnectAutorizado(null, 'secreto', 'secreto'), false);
});
