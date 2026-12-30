// Filtros de Stripe con datos sintéticos: el SDK es un doble.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import { depsReintento } from './reintento-stripe-deps.ts';

type Listas = Partial<Record<'subs' | 'pagos' | 'calendarios' | 'cargos' | 'facturas' | 'checkouts', unknown[]>>;
function vivos(l: Listas) {
  const lista = (data: unknown[] = []) => ({ list: async () => ({ data, has_more: false }) });
  const stripe = {
    subscriptions: lista(l.subs), paymentIntents: lista(l.pagos), subscriptionSchedules: lista(l.calendarios), charges: lista(l.cargos),
    invoices: { list: async ({ status }: { status: string }) => ({ data: (l.facturas ?? []).filter((f) => (f as { status: string }).status === status) }) },
    checkout: { sessions: lista(l.checkouts) },
  } as unknown as Stripe;
  return depsReintento({} as SupabaseClient, stripe, 'x').clienteConCobrosVivos('cus_1', 'acct_a');
}
const haceDias = (d: number) => Math.floor(Date.now() / 1000) - d * 86_400;
const cargo = (tipo: string, dias: number, extra = {}) => ({ status: 'succeeded', disputed: false, created: haceDias(dias), payment_method_details: { type: tipo }, ...extra });

test('todo terminado: no hay nada vivo', async () => {
  assert.equal(await vivos({
    subs: [{ status: 'canceled' }], pagos: [{ status: 'succeeded' }], calendarios: [{ status: 'released' }],
    cargos: [cargo('card', 1), cargo('sepa_debit', 500)], facturas: [{ status: 'paid' }],
  }), false);
});

test('cualquier cosa que aún pueda moverse bloquea', async () => {
  for (const l of [
    { subs: [{ status: 'active' }] }, { pagos: [{ status: 'processing' }] }, { calendarios: [{ status: 'not_started' }] },
    { cargos: [cargo('card', 200, { disputed: true })] }, { cargos: [cargo('sepa_debit', 900, { disputed: true })] }, { cargos: [cargo('sepa_debit', 20)] }, { cargos: [cargo('sepa_debit', 390)] },
    { facturas: [{ status: 'uncollectible' }] }, { facturas: [{ status: 'open' }] }, { checkouts: [{ id: 'cs_1' }] },
  ] as Listas[]) assert.equal(await vivos(l), true, JSON.stringify(Object.keys(l)));
});

test('con más de una página de resultados no se da por comprobado', async () => {
  const vacia = { list: async () => ({ data: [], has_more: false }) };
  const stripe = { subscriptions: { list: async () => ({ data: [], has_more: true }) }, paymentIntents: vacia } as unknown as Stripe;
  assert.equal(await depsReintento({} as SupabaseClient, stripe, 'x').clienteConCobrosVivos('cus_1', 'acct_a'), true);
});
