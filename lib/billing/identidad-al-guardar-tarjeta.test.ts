import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as modulo from 'node:module';
import { readFileSync } from 'node:fs';
import { idsDe } from './ids-compra.ts';

// Quién puede dejar su tarjeta (y su cliente de Stripe) en una ficha, en los cuatro sitios que la guardan: el webhook
// (Checkout alojado y cobro embebido) y el rescate del conciliador (recibo y plan). Son reales las dos rutas y el
// guardado; Stripe, la base y la entrega son de mentira y los datos, inventados.
type Fila = Record<string, unknown> & { id: string };
const t = {
  tablas: {} as Record<string, Fila[]>,
  sesion: null as Record<string, unknown> | null,
  intent: null as Record<string, unknown> | null,
  evento: null as Record<string, unknown> | null,
  fichaCreada: false,
  marcas: [] as string[],
  pendiente: [] as Promise<unknown>[],
  stripe: null as unknown,
  idsDe,
};
(globalThis as Record<string, unknown>).__id = t;

const lista = (items: () => unknown[]) => () => (async function* () { yield* items(); })();
t.stripe = {
  checkout: { sessions: { list: lista(() => (t.sesion ? [t.sesion] : [])), retrieve: async () => t.sesion } },
  paymentIntents: {
    list: lista(() => (t.intent ? [t.intent] : [])),
    retrieve: async () => ({ id: 'pi_x', status: 'succeeded', setup_future_usage: 'off_session', payment_method: { id: 'pm_de_quien_paga', type: 'card' }, latest_charge: null }),
    update: async () => ({}),
  },
  paymentMethods: { retrieve: async (id: string) => ({ id, type: 'card' }) },
  customers: {
    retrieve: async () => ({ created: Math.floor(Date.now() / 1000), metadata: {} }),
    update: async (id: string) => { t.marcas.push(id); },
  },
  disputes: { list: async () => ({ data: [] }) },
  refunds: { list: lista(() => []) },
};

const SUSTITUTOS: Record<string, string> = {
  '/lib/db/supabase-admin.ts': `export function getSupabaseAdmin() { return globalThis.__id.admin; }`,
  '/lib/billing/verificar-firma-stripe.ts': `export function verificarFirmaStripe() { return { ok: true, evento: globalThis.__id.evento, secretoIndice: 1 }; }`,
  '/lib/webhook-idempotencia.ts': `
    export * from 'REAL';
    export async function reclamarWebhookEvent() { return true; }
    export async function guardarCuentaStripeWebhook() { return true; }
    export async function marcarWebhookProcesado() {}
    export async function fallarWebhookEvent() {}`,
  '/lib/billing/entregar-plan-comprado.ts': `
    export * from 'REAL';
    export async function entregarPlanComprado(_a, c) {
      const t = globalThis.__id, ids = t.idsDe(c.sessionId);
      t.tablas.recibos.push({ id: ids.reciboId, studio_id: c.studioId, estado: 'COBRADO' });
      return { ok: true, reciboId: ids.reciboId, socioId: 'socia-1', suscripcionId: ids.suscripcionId, fichaCreada: t.fichaCreada };
    }`,
  '/lib/billing/confirmar-cobro.ts': `
    export * from 'REAL';
    export async function confirmarCobroRecibo() { return { ok: true, yaEstaba: false }; }
    export async function consumirCodigoDescuentoSiAplica() {}`,
  '/lib/inngest/client.ts': `export const inngest = { createFunction: () => ({}), send: async () => {} };`,
};

type Resuelto = { url: string; shortCircuit?: boolean };
type Ganchos = {
  resolve(specifier: string, context: { parentURL?: string }, next: (s: string, c: unknown) => Resuelto): Resuelto;
  load(url: string, context: unknown, next: (u: string, c: unknown) => unknown): unknown;
};
(modulo as unknown as { registerHooks(g: Ganchos): void }).registerHooks({
  resolve(specifier, context, nextResolve) {
    // Stripe entero de mentira: ninguna llamada puede salir a la red.
    if (specifier === 'stripe') return { url: 'sustituto:stripe|', shortCircuit: true };
    const r = nextResolve(specifier, context);
    if (r.url.endsWith('?real') || context.parentURL?.startsWith('sustituto:')) return r;
    if (specifier === 'next/server' && !context.parentURL?.includes('/node_modules/')) return { url: `sustituto:next|${r.url}`, shortCircuit: true };
    const clave = Object.keys(SUSTITUTOS).find(k => r.url.endsWith(k));
    return clave ? { url: `sustituto:${clave}|${r.url}`, shortCircuit: true } : r;
  },
  load(url, context, nextLoad) {
    if (!url.startsWith('sustituto:')) return nextLoad(url, context);
    const [clave, real] = url.slice('sustituto:'.length).split('|');
    const source = clave === 'stripe' ? 'export default class Stripe { constructor() { return globalThis.__id.stripe; } }'
      // `after` fuera de una petición de Next no existe: se guarda la promesa para esperarla.
      : clave === 'next' ? `import real from '${real}?real';
          export const NextResponse = real.NextResponse; export const NextRequest = real.NextRequest;
          export const after = (f) => { globalThis.__id.pendiente.push(Promise.resolve().then(f)); };`
      : SUSTITUTOS[clave].replace('REAL', `${real}?real`);
    return { format: 'module', shortCircuit: true, source };
  },
});

function consulta(tabla: string) {
  const filtros: ((f: Fila) => boolean)[] = [];
  let cambio: Record<string, unknown> | null = null;
  let una = false;
  const q: Record<string | symbol, unknown> = new Proxy({}, {
    get(_o, k) {
      if (k === 'then') {
        const filas = (t.tablas[tabla] ?? []).filter(f => filtros.every(x => x(f)));
        if (cambio) filas.forEach(f => Object.assign(f, cambio));
        return (ok: (v: unknown) => void) => ok({ data: una ? filas[0] ?? null : filas.map(f => ({ ...f })), error: null });
      }
      return (...a: unknown[]) => {
        if (k === 'eq') filtros.push(f => !((a[0] as string) in f) || f[a[0] as string] === a[1]);
        if (k === 'update') cambio = a[0] as Record<string, unknown>;
        if (k === 'insert') { (t.tablas[tabla] ??= []).push({ ...(a[0] as Fila) }); return Promise.resolve({ error: null }); }
        if (k === 'maybeSingle' || k === 'single') una = true;
        return q;
      };
    },
  });
  return q;
}
(t as Record<string, unknown>).admin = { from: consulta, rpc: async () => ({ data: [], error: null }) };

const ficha = () => t.tablas.socios[0];
const guardado = () => [ficha().stripe_payment_method_id ?? null, ficha().stripe_customer_id ?? null, t.marcas.length];
const NADA = [null, null, 0];

beforeEach(() => {
  t.tablas = { studios: [{ id: 'studio-t', stripe_account_id: 'acct_test' }], socios: [{ id: 'socia-1', studio_id: 'studio-t' }], recibos: [] };
  Object.assign(t, { sesion: null, intent: null, evento: null, fichaCreada: false, marcas: [], pendiente: [] });
  process.env.STRIPE_SECRET_KEY = 'sk_test_de_mentira';
  process.env.STRIPE_CONNECT_WEBHOOK_SECRET = 'whsec_de_mentira';
});

const sesionDe = (metadata: Record<string, string>) => ({
  id: 'cs_test_1', mode: 'payment', status: 'complete', payment_status: 'paid', created: Math.floor(Date.now() / 1000) - 600,
  amount_total: 1500, payment_intent: 'pi_x', customer: 'cus_de_quien_paga',
  customer_details: { email: 'socia@example.test', name: 'Socia de prueba' }, metadata: { studioId: 'studio-t', ...metadata },
});
const intentDe = (metadata: Record<string, string>) => ({
  id: 'pi_x', status: 'succeeded', created: Math.floor(Date.now() / 1000) - 600, amount: 1500, amount_received: 1500, currency: 'eur',
  customer: 'cus_de_quien_paga', payment_method: { id: 'pm_de_quien_paga', type: 'card' }, setup_future_usage: 'off_session',
  metadata: { studioId: 'studio-t', planId: 'plan-t', origen: 'plan_web_embebido', socioEmail: 'socia@example.test', ...metadata },
});

const webhook = async (type: string, object: unknown) => {
  t.evento = { id: 'evt_1', type, account: 'acct_test', livemode: false, created: Math.floor(Date.now() / 1000), data: { object } };
  const { POST } = await import('../../app/api/stripe/webhook/route.ts');
  const res = await POST(new Request('http://localhost/api/stripe/webhook', { method: 'POST', body: '{}', headers: { 'stripe-signature': 'x' } }) as never);
  assert.equal(res.status, 200);
  await Promise.all(t.pendiente);
};
const rescate = async () => {
  const { conciliarEstudio } = await import('../inngest/conciliar-cobros.ts');
  await conciliarEstudio((t as unknown as { admin: never }).admin, t.stripe as never, { id: 'studio-t', stripe_account_id: 'acct_test' });
};

// Cada puerta, con quien no demuestra ser la titular y con quien sí.
type Caso = { nombre: string; metadata: Record<string, string>; fichaCreada?: boolean; guarda: boolean; marca?: boolean };
const PLAN: Caso[] = [
  { nombre: 'invitada con el correo de una socia', metadata: { planId: 'plan-t' }, guarda: false },
  { nombre: 'enlace de WhatsApp pagado por cualquiera', metadata: { planId: 'plan-t', socioId: 'socia-1', whatsappPagoId: 'wa-1' }, guarda: false },
  { nombre: 'la titular con su sesión', metadata: { planId: 'plan-t', socioId: 'socia-1', pagadorVerificado: '1' }, guarda: true, marca: true },
  { nombre: 'ficha nacida de esta compra', metadata: { planId: 'plan-t' }, fichaCreada: true, guarda: true, marca: true },
];
const RECIBO: Caso[] = [
  { nombre: 'recibo pagado por el enlace', metadata: { reciboId: 'rec-1', socioId: 'socia-1' }, guarda: false },
  { nombre: 'recibo pagado por la titular', metadata: { reciboId: 'rec-1', socioId: 'socia-1', pagadorVerificado: '1' }, guarda: true, marca: true },
];
const EMBEBIDO: Caso[] = [
  { nombre: 'invitada con el correo de una socia', metadata: {}, guarda: false },
  { nombre: 'la titular con su sesión (cliente ya marcado al crearse)', metadata: { socioId: 'socia-1' }, guarda: true, marca: false },
  { nombre: 'ficha nacida de esta compra', metadata: {}, fichaCreada: true, guarda: true, marca: true },
];
const esperado = (c: Caso) => (c.guarda ? ['pm_de_quien_paga', 'cus_de_quien_paga', c.marca ? 1 : 0] : NADA);

const PUERTAS: [string, Caso[], (c: Caso) => Promise<void>][] = [
  ['webhook, Checkout de plan', PLAN, c => webhook('checkout.session.completed', sesionDe(c.metadata))],
  ['webhook, Checkout de recibo', RECIBO, c => { t.tablas.recibos.push({ id: 'rec-1', studio_id: 'studio-t', estado: 'PENDIENTE' }); return webhook('checkout.session.completed', sesionDe(c.metadata)); }],
  ['webhook, cobro embebido', EMBEBIDO, c => webhook('payment_intent.succeeded', intentDe(c.metadata))],
  ['rescate, Checkout de plan', PLAN, c => { t.sesion = sesionDe(c.metadata); return rescate(); }],
  ['rescate, Checkout de recibo', RECIBO, c => { t.sesion = sesionDe(c.metadata); t.tablas.recibos.push({ id: 'rec-1', studio_id: 'studio-t', estado: 'PENDIENTE' }); return rescate(); }],
  ['rescate, cobro embebido', EMBEBIDO, c => { t.intent = intentDe(c.metadata); return rescate(); }],
];

for (const [puerta, casos, pagar] of PUERTAS) {
  for (const c of casos) {
    test(`${puerta}: ${c.nombre}`, async () => {
      t.fichaCreada = c.fichaCreada ?? false;
      await pagar(c);
      // La compra se registra siempre; lo que cambia es si se vincula la tarjeta.
      if (!c.metadata.reciboId) assert.equal(t.tablas.recibos.length, 1);
      assert.deepEqual(guardado(), esperado(c));
    });
  }
}

// Quién pone la marca. Guardia sobre el fichero: montar el checkout entero pide media base de datos.
test('el checkout marca `pagadorVerificado` solo tras identificar a la titular por su sesión', () => {
  const f = readFileSync(new URL('../../app/api/stripe/checkout/route.ts', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  assert.deepEqual(f.match(/(?<!metadata\.)pagadorVerificado = [^;]+;/g), [
    'pagadorVerificado = false;',
    'pagadorVerificado = !!socioIdDeSesion && socioIdDeSesion === socioId;',
    'pagadorVerificado = true;',
  ]);
  const marca = f.indexOf('pagadorVerificado = true;');
  const enlace = f.indexOf('socioId = enlaceWhatsapp.socioId;');
  const sesion = f.indexOf('socioId = await socioAutenticado(usuario.userId, body.studioId);');
  // Va en la rama de la sesión, detrás del rechazo de quien no tiene ficha; nunca en la del enlace.
  assert.ok(enlace > 0 && sesion > enlace && marca > sesion);
  assert.match(f.slice(sesion, marca), /if \(!socioId\) \{\s*return /);
  assert.match(f, /if \(pagadorVerificado\) metadata\.pagadorVerificado = '1';/);
});
