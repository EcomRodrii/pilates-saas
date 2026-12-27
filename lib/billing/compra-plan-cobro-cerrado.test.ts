import { test } from 'node:test';
import assert from 'node:assert/strict';
import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import { pagadaTrasCobroCerrado } from './compra-plan-abierta-servidor.ts';

// La pantalla vuelve a pedir pagar un plan porque su cobro estaba cerrado. Si otra pantalla ya lo pagó,
// no se abre otro, aunque la compra esté entregada y su fila ya no esté viva.

const AHORA = 1_780_000_000;
const pi = (id: string, status: string, extra: Partial<Stripe.PaymentIntent> = {}) => ({
  id, status, client_secret: `${id}_secret_x`, created: AHORA,
  metadata: { origen: 'plan_web_embebido', studioId: 'st-1', socioId: 'so-1', planId: 'pl-1' }, latest_charge: null, ...extra,
}) as unknown as Stripe.PaymentIntent;

function escenario(cobros: Stripe.PaymentIntent[], filas: string[], errorFilas: unknown = null, filtros: unknown[][] = []) {
  const stripe = {
    paymentIntents: {
      retrieve: async (id: string) => {
        const c = cobros.find((x) => x.id === id);
        if (!c) throw new Error('red');
        return c;
      },
    },
    // Un cargo devuelto solo cuenta con su reembolso completado.
    refunds: { list: async () => ({ data: [{ status: 'succeeded', amount: 5000 }] }) },
  } as unknown as Stripe;
  const consulta = {
    select: () => consulta, order: () => consulta,
    eq: (...f: unknown[]) => { filtros.push(['eq', ...f]); return consulta; },
    gte: (...f: unknown[]) => { filtros.push(['gte', ...f]); return consulta; },
    limit: async () => ({ data: errorFilas ? null : filas.map((payment_intent_id) => ({ payment_intent_id })), error: errorFilas }),
  };
  const admin = { from: () => consulta } as unknown as SupabaseClient;
  return (p: Partial<Parameters<typeof pagadaTrasCobroCerrado>[3]> = {}) => pagadaTrasCobroCerrado(admin, stripe, 'acct_1', {
    studioId: 'st-1', socioId: 'so-1', email: 'a@example.com', planId: 'pl-1', secreto: 'pi_1_secret_x', ...p,
  });
}

test('otra pantalla ya lo pagó (o lo está pagando): no se abre otro cobro', async () => {
  for (const estado of ['succeeded', 'processing']) {
    assert.equal(await escenario([pi('pi_1', 'canceled'), pi('pi_2', estado)], ['pi_2'])(), 'si', estado);
  }
});

test('nadie lo ha pagado, o se devolvió entero: se puede volver a cobrar', async () => {
  assert.equal(await escenario([pi('pi_1', 'canceled')], ['pi_1'])(), 'no');
  assert.equal(await escenario([pi('pi_1', 'canceled'), pi('pi_2', 'requires_payment_method')], ['pi_2'])(), 'no');
  const devuelto = pi('pi_2', 'succeeded', { latest_charge: { refunded: true, amount: 5000 } as Stripe.Charge });
  assert.equal(await escenario([pi('pi_1', 'canceled'), devuelto], ['pi_2'])(), 'no');
});

test('solo cuenta el cobro cerrado de esta persona y este plan, con su secreto', async () => {
  const s = escenario([pi('pi_1', 'canceled'), pi('pi_2', 'succeeded')], ['pi_2']);
  assert.equal(await s({ secreto: 'pi_1_secret_otro' }), 'no');
  assert.equal(await s({ socioId: 'so-2' }), 'no');
  assert.equal(await s({ planId: 'pl-2' }), 'no');
  // Un cobro que no está cancelado no es este caso: lo decide la regla de siempre.
  assert.equal(await escenario([pi('pi_1', 'succeeded'), pi('pi_2', 'succeeded')], ['pi_2'])(), 'no');
});

test('sin poder mirarlo, no se crea otro', async () => {
  assert.equal(await escenario([pi('pi_1', 'canceled')], ['pi_2'])(), 'no-se-sabe');
  assert.equal(await escenario([pi('pi_1', 'canceled')], [], { code: 'XX000', message: 'caída' })(), 'no-se-sabe');
});

test('mira las compras de ese estudio, pagador y plan abiertas desde el cobro cerrado', async () => {
  const filtros: unknown[][] = [];
  await escenario([pi('pi_1', 'canceled')], [], null, filtros)();
  assert.deepEqual(filtros, [
    ['eq', 'studio_id', 'st-1'], ['eq', 'pagador', 'so-1'], ['eq', 'plan_id', 'pl-1'],
    ['gte', 'creado_en', new Date((AHORA - 5) * 1000).toISOString()],
  ]);
});
