import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as modulo from 'node:module';
import Stripe from 'stripe';

// La compra de una clase por Checkout: si el pago no se puede anotar, el webhook contesta 500 ANTES de `after()`
// y suelta la reclamación para que la reentrega de Stripe entre. El `POST` es el real; la base, de memoria.
const t = { falla: true, filas: [] as unknown[], soltadas: 0 };
(globalThis as Record<string, unknown>).__webhook = t;

const SUSTITUTOS: Record<string, string> = {
  '/lib/db/supabase-admin.ts': `
    export function getSupabaseAdmin() {
      const t = globalThis.__webhook;
      return { from(tabla) {
        const q = { select: () => q, eq: () => q, order: () => q, limit: () => q,
          maybeSingle: async () => ({ data: tabla === 'studios' ? { id: 'studio-t' } : null, error: null }),
          insert: async (f) => { if (t.falla) return { error: { code: '08006', message: 'conexión perdida' } }; t.filas.push(f); return { error: null }; } };
        return q;
      } };
    }`,
  '/lib/webhook-idempotencia.ts': `
    export * from 'REAL';
    export async function reclamarWebhookEvent() { return true; }
    export async function guardarCuentaStripeWebhook() { return true; }
    export async function fallarWebhookEvent() { globalThis.__webhook.soltadas++; }`,
};
type Resuelto = { url: string; shortCircuit?: boolean };
type Ganchos = {
  resolve(specifier: string, context: { parentURL?: string }, next: (s: string, c: unknown) => Resuelto): Resuelto;
  load(url: string, context: unknown, next: (u: string, c: unknown) => unknown): unknown;
};
(modulo as unknown as { registerHooks(g: Ganchos): void }).registerHooks({
  resolve(specifier, context, nextResolve) {
    const r = nextResolve(specifier, context);
    if (r.url.endsWith('?real') || context.parentURL?.startsWith('sustituto:')) return r;
    const clave = Object.keys(SUSTITUTOS).find(k => r.url.endsWith(k));
    return clave ? { url: `sustituto:${clave}|${r.url}`, shortCircuit: true } : r;
  },
  load(url, context, nextLoad) {
    if (!url.startsWith('sustituto:')) return nextLoad(url, context);
    const [clave, real] = url.slice('sustituto:'.length).split('|');
    return { format: 'module', shortCircuit: true, source: SUSTITUTOS[clave].replace('REAL', `${real}?real`) };
  },
});

test('sin poder anotar el pago de la clase: 500 y reclamación suelta; nada de 200', async () => {
  process.env.STRIPE_SECRET_KEY = 'sk_live_de_mentira';
  process.env.STRIPE_CONNECT_WEBHOOK_SECRET = 'whsec_de_mentira';
  const cuerpo = JSON.stringify({
    id: 'evt_1', type: 'checkout.session.completed', account: 'acct_test', livemode: true, created: 1,
    data: { object: { id: 'cs_live_x', payment_status: 'paid', payment_intent: 'pi_x', amount_total: 1500, created: 1,
      metadata: { studioId: 'studio-t', sesionId: 'ses-1', planId: 'plan-1' } } },
  });
  const firma = new Stripe('sk_live_de_mentira').webhooks.generateTestHeaderString({ payload: cuerpo, secret: 'whsec_de_mentira' });
  const { POST } = await import('../../app/api/stripe/webhook/route.ts');
  const res = await POST(new Request('http://localhost/api/stripe/webhook', { method: 'POST', body: cuerpo, headers: { 'stripe-signature': firma } }) as never);
  assert.deepEqual([res.status, t.filas.length, t.soltadas], [500, 0, 1]);
});
