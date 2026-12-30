import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as modulo from 'node:module';
import { idsDe } from './ids-compra.ts';

// La devolución o la disputa llegan ANTES que `checkout.session.completed` (su manejador no encontró recibo). Son
// reales el `POST` del webhook, `reservarClaseSiElCobroSigue` y la fila del pago; la base, Stripe, la entrega, la
// reserva, los avisos y la anotación del reembolso son de mentira.
type Fila = Record<string, unknown> & { id: string };
const t = {
  tablas: {} as Record<string, Fila[]>,
  despues: [] as (() => Promise<void>)[],
  cargo: {} as Record<string, unknown>,
  disputa: 'needs_response', avisos: 0, reservas: 0, reversiones: [] as string[],
  idsDe,
};
(globalThis as Record<string, unknown>).__orden = t;

const SUSTITUTOS: Record<string, string> = {
  '/lib/db/supabase-admin.ts': `
    export function getSupabaseAdmin() {
      const t = globalThis.__orden;
      return {
        rpc: async (nombre, a) => {
          if (nombre !== 'registrar_resultado_pago_clase') return { data: [], error: null };
          const f = t.tablas.pagos_clase.find(x => x.id === a.p_id);
          Object.assign(f, { estado: a.p_estado, motivo: a.p_motivo ?? null });
          return { data: [{ estado: f.estado, motivo: f.motivo, cambiado: true }], error: null };
        },
        from(tabla) {
          const filtros = []; let una = false;
          const q = new Proxy({}, { get(_o, k) {
            if (k === 'then') {
              const filas = (t.tablas[tabla] ?? []).filter(f => filtros.every(x => x(f)));
              return (ok) => ok({ data: una ? filas[0] ?? null : filas, error: null });
            }
            return (...a) => {
              if (k === 'eq') filtros.push(f => !(a[0] in f) || f[a[0]] === a[1]);
              if (k === 'maybeSingle' || k === 'single') una = true;
              if (k === 'insert') { (t.tablas[tabla] ??= []).push({ ...a[0] }); return Promise.resolve({ error: null }); }
              return q;
            };
          } });
          return q;
        },
      };
    }`,
  '/lib/webhook-idempotencia.ts': `
    export * from 'REAL';
    export async function reclamarWebhookEvent() { return true; }
    export async function guardarCuentaStripeWebhook() { return true; }
    export async function marcarWebhookProcesado() {}
    export async function fallarWebhookEvent() {}`,
  '/lib/billing/entregar-plan-comprado.ts': `
    export * from 'REAL';
    export async function entregarPlanComprado(_a, c) {
      const ids = globalThis.__orden.idsDe(c.sessionId);
      return { ok: true, reciboId: ids.reciboId, socioId: c.socioId, suscripcionId: ids.suscripcionId, reciboMatriculaId: ids.reciboMatriculaId, fichaCreada: false };
    }`,
  '/lib/billing/procesar-reembolso.ts': `
    export * from 'REAL';
    export async function procesarChargeRefunded(_a, p) { globalThis.__orden.reversiones.push('reembolso ' + p.reciboId + ' ' + p.reciboMatriculaId); return { ok: true, huboEfecto: true }; }
    export async function procesarDisputeClosed(_a, p) { globalThis.__orden.reversiones.push('disputa ' + p.reciboId); return { ok: true, huboEfecto: true }; }`,
  '/lib/db/supabase-data-admin.ts': `
    export * from 'REAL';
    export async function reservarPlazaTrasPagoPublico(p) {
      globalThis.__orden.reservas++;
      return { ok: true, estado: 'CONFIRMADA', reservaId: globalThis.__orden.idsDe(p.paymentIntentId).reservaId };
    }`,
  '/lib/notifications/emit.ts': `
    export * from 'REAL';
    export async function emitirReservaPagadaSinPlaza() { globalThis.__orden.avisos++; }`,
};
const DE_LA_RUTA: Record<string, string> = {
  'next/server': `
    export const NextRequest = Request;
    export const NextResponse = { json: (cuerpo, init) => Response.json(cuerpo, init) };
    export function after(f) { globalThis.__orden.despues.push(f); }`,
  stripe: `
    import Real from 'REAL';
    export default class {
      constructor() {
        const t = globalThis.__orden;
        this.webhooks = new Real('sk_live_de_mentira').webhooks;
        this.paymentIntents = {
          retrieve: async (id) => ({ id, status: 'succeeded', metadata: {}, latest_charge: { id: 'ch_1', amount: 1500, amount_refunded: 0, refunded: false, disputed: false, ...t.cargo } }),
          update: async () => ({}),
        };
        this.disputes = { list: async () => ({ data: [{ id: 'dp_1', status: t.disputa, amount: 1500 }] }) };
        this.refunds = { list: () => (async function* () { yield { status: 'succeeded' }; })() };
      }
    }`,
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
    if (DE_LA_RUTA[specifier] && context.parentURL?.endsWith('/api/stripe/webhook/route.ts')) {
      return { url: `sustituto:${specifier}|${r.url}`, shortCircuit: true };
    }
    const clave = Object.keys(SUSTITUTOS).find(k => r.url.endsWith(k));
    return clave ? { url: `sustituto:${clave}|${r.url}`, shortCircuit: true } : r;
  },
  load(url, context, nextLoad) {
    if (!url.startsWith('sustituto:')) return nextLoad(url, context);
    const [clave, real] = url.slice('sustituto:'.length).split('|');
    const fuente = SUSTITUTOS[clave] ?? DE_LA_RUTA[clave];
    return { format: 'module', shortCircuit: true, source: fuente.replace("'REAL'", `'${real}?real'`) };
  },
});

async function llegaLaCompra() {
  process.env.STRIPE_SECRET_KEY = 'sk_live_de_mentira';
  process.env.STRIPE_CONNECT_WEBHOOK_SECRET = 'whsec_de_mentira';
  t.tablas = { studios: [{ id: 'studio-t' }], pagos_clase: [], reservas: [] };
  Object.assign(t, { despues: [], cargo: {}, disputa: 'needs_response', avisos: 0, reservas: 0, reversiones: [] });
}
async function entregarElEvento() {
  const Stripe = (await import('stripe')).default;
  const cuerpo = JSON.stringify({
    id: 'evt_1', type: 'checkout.session.completed', account: 'acct_test', livemode: true, created: Math.floor(Date.now() / 1000),
    data: { object: { id: 'cs_live_orden', mode: 'payment', payment_status: 'paid', payment_intent: 'pi_live_orden', amount_total: 1500, created: 1,
      metadata: { studioId: 'studio-t', sesionId: 'ses-1', planId: 'plan-1', socioId: 'socia-1' } } },
  });
  const firma = new Stripe('sk_live_de_mentira').webhooks.generateTestHeaderString({ payload: cuerpo, secret: 'whsec_de_mentira' });
  const { POST } = await import('../../app/api/stripe/webhook/route.ts');
  const res = await POST(new Request('http://localhost/api/stripe/webhook', { method: 'POST', body: cuerpo, headers: { 'stripe-signature': firma } }) as never);
  assert.equal(res.status, 200);
  for (const f of t.despues) await f();
}
const fila = () => t.tablas.pagos_clase[0];
const ids = idsDe('cs_live_orden');

test('control: cobro vivo, la clase se reserva', async () => {
  await llegaLaCompra();
  await entregarElEvento();
  assert.deepEqual([t.reservas, fila().estado, t.reversiones], [1, 'RESERVADA', []]);
});

test('devolución total anterior a la compra: sin clase, y se revierte plan y matrícula', async () => {
  await llegaLaCompra();
  t.cargo = { refunded: true, amount_refunded: 1500 };
  await entregarElEvento();
  assert.deepEqual([t.reservas, fila().estado, fila().motivo], [0, 'COMPENSADA', 'PAGADO_SIN_USAR']);
  assert.deepEqual(t.reversiones, [`reembolso ${ids.reciboId} ${ids.reciboMatriculaId}`]);
});

test('disputa perdida anterior a la compra: sin clase y se revierte', async () => {
  await llegaLaCompra();
  t.cargo = { disputed: true };
  t.disputa = 'lost';
  await entregarElEvento();
  assert.deepEqual([t.reservas, fila().estado, t.reversiones], [0, 'COMPENSADA', [`disputa ${ids.reciboId}`]]);
});

test('disputa abierta anterior a la compra: ni reserva ni cierre, y el mostrador se entera', async () => {
  await llegaLaCompra();
  t.cargo = { disputed: true };
  await entregarElEvento();
  assert.deepEqual([t.reservas, fila().estado, t.avisos, t.reversiones], [0, 'ABIERTO', 1, []]);
});
