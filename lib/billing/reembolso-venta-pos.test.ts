// El webhook de Stripe (la ruta de verdad) y la conciliación sobre una venta de Caja, con Stripe y la base simulados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { sincronizarReembolsoVentaPos } from './reembolso-venta-pos.ts';
import { conciliarRefundsPosEstudio } from '../inngest/conciliar-reembolsos.ts';

// La ruta se ejecuta entera; solo se sustituyen la red (Stripe), la base y lo que exige un servidor de Next.
const falso = (codigo: string) => ({ url: `data:text/javascript,${encodeURIComponent(codigo)}`, shortCircuit: true as const });
registerHooks({
  resolve: (e, c, sig) => {
    if (e === 'stripe' && c.parentURL?.includes('/api/stripe/webhook/')) {
      return falso('export default class { constructor() { return globalThis.__stripe; } }');
    }
    if (e === '@/lib/db/supabase-admin' && c.parentURL?.includes('/api/stripe/webhook/')) {
      return falso('export const getSupabaseAdmin = () => globalThis.__admin;');
    }
    if (e === 'next/server' && c.parentURL?.includes('/api/stripe/webhook/')) {
      return falso(`export const after = (f) => globalThis.__despues.push(f);
        export const NextRequest = Request; export const NextResponse = Response;`);
    }
    return sig(e, c);
  },
});
Object.assign(process.env, { STRIPE_SECRET_KEY: 'sk_test_prueba', STRIPE_CONNECT_WEBHOOK_SECRET: 'whsec_prueba' });
const g = globalThis as unknown as { __stripe: unknown; __admin: unknown; __despues: (() => Promise<void>)[] };

type Fila = Record<string, unknown>;

/** Lo justo del cliente de Supabase, con estado: filtros eq/is/or(lt) y la referencia única de `devoluciones`. */
function base() {
  const venta = (id: string, studio: string): Fila => ({
    id, studio_id: studio, stripe_payment_intent_id: 'pi_1', socio_id: null, total: 20, recibo_id: `rec-${id}`,
    importe_devuelto: 0, devuelta_en: null,
  });
  const tablas: Record<string, Fila[]> = {
    ventas_pos: [venta('v1', 'e1'), venta('v2', 'e2')], devoluciones: [],
    studios: [{ id: 'e1', stripe_account_id: 'acct_1' }, { id: 'e2', stripe_account_id: 'acct_2' }],
  };
  const rpcs: string[] = [];
  const admin = {
    from(tabla: string) {
      const filtros: ((f: Fila) => boolean)[] = [];
      let cambio: Fila | null = null;
      let nueva: Fila | null = null;
      const correr = () => {
        const filas = (tablas[tabla] ??= []);
        if (nueva) {
          if (filas.some((f) => f.referencia === nueva!.referencia)) return { data: null, error: { code: '23505', message: 'duplicada' } };
          filas.push({ id: `dev-${filas.length}`, ...nueva });
          return { data: filas.at(-1)!, error: null };
        }
        const hallada = filas.filter((f) => filtros.every((ok) => ok(f)));
        if (cambio) hallada.forEach((f) => Object.assign(f, cambio));
        return { data: hallada[0] ? { ...hallada[0] } : null, error: null };
      };
      const q = {
        select: () => q, order: () => q, limit: () => q, neq: () => q, in: () => q,
        insert: (f: Fila) => { nueva = f; return q; },
        update: (f: Fila) => { cambio = f; return q; },
        eq: (k: string, v: unknown) => { filtros.push((f) => f[k] === v); return q; },
        is: (k: string, v: unknown) => { filtros.push((f) => (f[k] ?? null) === v); return q; },
        or: (expr: string) => {
          const tope = Number(expr.split('.lt.')[1]);
          filtros.push((f) => f.importe_devuelto == null || Number(f.importe_devuelto) < tope);
          return q;
        },
        maybeSingle: async () => correr(),
        single: async () => correr(),
        then: (res: (v: unknown) => unknown) => Promise.resolve(correr()).then(res),
      };
      return q;
    },
    rpc: async (nombre: string) => { rpcs.push(nombre); return { data: /reclamar/.test(nombre) ? true : null, error: null }; },
  };
  const v = (id: string) => tablas.ventas_pos.find((f) => f.id === id)!;
  return { admin: admin as never, tablas, rpcs, v };
}

type R = { id: string; amount: number; currency: string; status: string };
const re = (id: string, amount: number, status = 'succeeded', currency = 'eur'): R => ({ id, amount, currency, status });

function stripe(reembolsos: R[], cargo: Partial<{ amount: number; currency: string; payment_intent: string }> = {}) {
  const charge = { id: 'ch_1', amount: 2000, currency: 'eur', payment_intent: 'pi_1', refunded: false, ...cargo };
  const escritas: string[] = [];
  return {
    escritas,
    charges: { retrieve: async () => charge },
    paymentIntents: { retrieve: async () => ({ id: 'pi_1', metadata: { origen: 'pos_terminal' } }) },
    refunds: {
      // Como el SDK: se puede esperar (una página) o recorrer con `for await`.
      list: () => Object.assign(Promise.resolve({ has_more: false, data: reembolsos }), {
        async *[Symbol.asyncIterator]() { for (const r of reembolsos) yield { ...r, charge }; },
      }),
      create: () => { escritas.push('create'); throw new Error('no se crean reembolsos aquí'); },
    },
  };
}

const aviso = (b: ReturnType<typeof base>, s: ReturnType<typeof stripe>, fallido = false, studioId = 'e1') =>
  sincronizarReembolsoVentaPos(b.admin, s as never, {
    studioId, paymentIntentId: 'pi_1', chargeId: 'ch_1', stripeAccount: 'acct_1', fallido, fuente: 'webhook',
  });
const devuelto = (b: ReturnType<typeof base>) => [b.v('v1').importe_devuelto, b.v('v1').devuelta_en != null];

test('parcial confirmado con otro pendiente: nada; cuando el pendiente falla, se apunta solo el confirmado', async () => {
  const b = base();
  const pendiente = [re('re_a', 500), re('re_b', 1500, 'pending')];
  assert.equal((await aviso(b, stripe(pendiente))).huboEfecto, false);
  assert.deepEqual([devuelto(b), b.tablas.devoluciones.length, b.rpcs.length], [[0, false], 0, 0], 'ni importe ni derechos');
  const fallado = stripe([re('re_a', 500), re('re_b', 1500, 'failed')]);
  for (let i = 0; i < 3; i++) assert.equal((await aviso(b, fallado, true)).ok, true);
  await aviso(b, fallado); // el aviso viejo de «devuelto», que llega tarde
  assert.deepEqual([devuelto(b), b.tablas.devoluciones.length], [[5, false], 1], 'una vez, y sin duplicar');
  assert.equal(b.v('v2').importe_devuelto, 0, 'la venta del otro estudio no se toca');
});

test('total confirmado: marca la venta una vez y repetir no cambia nada', async () => {
  const b = base();
  const s = stripe([re('re_a', 500), re('re_b', 1500)]);
  await aviso(b, s);
  const fecha = b.v('v1').devuelta_en;
  await aviso(b, s); await aviso(b, s, true);
  assert.deepEqual([b.v('v1').importe_devuelto, b.v('v1').devuelta_en, b.tablas.devoluciones.length], [20, fecha, 1]);
  assert.equal(s.escritas.length, 0);
});

test('un total que luego falla se deshace; repetido desde Stripe vuelve a constar aunque la referencia esté usada', async () => {
  const b = base();
  await aviso(b, stripe([re('re_a', 2000)]));
  await aviso(b, stripe([re('re_a', 2000, 'failed')]), true);
  assert.deepEqual(devuelto(b), [0, false]);
  await aviso(b, stripe([re('re_a', 2000, 'failed'), re('re_c', 2000)]));
  assert.deepEqual([devuelto(b), b.tablas.devoluciones.length], [[20, true], 1]);
});

test('un apuntado que falla se deshace aunque otro siga pendiente; el otro consta al salir', async () => {
  const b = base();
  await aviso(b, stripe([re('re_a', 2000)]));
  await aviso(b, stripe([re('re_a', 2000, 'failed'), re('re_b', 500, 'pending')]), true);
  assert.deepEqual(devuelto(b), [0, false]);
  await aviso(b, stripe([re('re_a', 2000, 'failed'), re('re_b', 500)]));
  assert.deepEqual(devuelto(b), [5, false]);
});

test('sin un fallo, lo apuntado nunca baja (un aviso atrasado o una lectura anterior)', async () => {
  const b = base();
  b.v('v1').importe_devuelto = 10;
  await aviso(b, stripe([re('re_a', 500)]));
  assert.equal(b.v('v1').importe_devuelto, 10);
});

test('moneda, cobro, estado o estudio que no cuadran: no se escribe nada', async () => {
  for (const [s, estudio] of [
    [stripe([re('re_a', 500)], { currency: 'usd' }), 'e1'],
    [stripe([re('re_a', 500)], { payment_intent: 'pi_otro' }), 'e1'],
    [stripe([re('re_a', 500, 'succeeded', 'usd')]), 'e1'],
    [stripe([re('re_a', 500, 'requires_action')]), 'e1'],
    [stripe([re('re_a', 500, 'raro')]), 'e1'],
    [stripe([re('re_a', 500)]), 'e3'],
  ] as const) {
    const b = base();
    await aviso(b, s, false, estudio);
    assert.deepEqual([b.v('v1').importe_devuelto, b.v('v2').importe_devuelto, b.tablas.devoluciones.length], [0, 0, 0]);
  }
});

test('conciliación nocturna: con un pendiente no apunta; confirmado, apunta una sola vez', async () => {
  const b = base();
  const estudio = { id: 'e1', stripe_account_id: 'acct_1' };
  await conciliarRefundsPosEstudio(b.admin, stripe([re('re_a', 500), re('re_b', 500, 'pending')]) as never, estudio);
  assert.deepEqual([b.v('v1').importe_devuelto, b.tablas.devoluciones.length], [0, 0]);
  const hechos = stripe([re('re_a', 500), re('re_b', 500)]);
  await conciliarRefundsPosEstudio(b.admin, hechos as never, estudio);
  await conciliarRefundsPosEstudio(b.admin, hechos as never, estudio);
  await aviso(b, hechos);
  assert.deepEqual([b.v('v1').importe_devuelto, b.tablas.devoluciones.length, b.v('v2').importe_devuelto], [10, 1, 0]);
});

const { POST } = await import('../../app/api/stripe/webhook/route.ts');

let n = 0;
/** Un evento firmado que entra por POST, y lo que la ruta deja para después de contestar. */
async function evento(b: ReturnType<typeof base>, s: ReturnType<typeof stripe>, type: string, object: Fila, account = 'acct_1') {
  g.__admin = b.admin;
  g.__despues = [];
  g.__stripe = { ...s, webhooks: { constructEvent: (body: string) => JSON.parse(body) } };
  const r = await (POST as unknown as (req: Request) => Promise<Response>)(new Request('http://t.test/api/stripe/webhook', {
    method: 'POST', headers: { 'stripe-signature': 't=1,v1=x' },
    body: JSON.stringify({ id: `evt_${++n}`, type, account, livemode: true, data: { object } }),
  }));
  assert.equal(r.status, 200);
  for (const f of g.__despues) await f();
}
const cargoDevuelto = { id: 'ch_1', payment_intent: 'pi_1', amount: 2000, amount_refunded: 2000, refunded: true, metadata: {} };
const unReembolso = (status: string) => ({ id: 're_b', object: 'refund', status, charge: 'ch_1', payment_intent: 'pi_1', amount: 1500, currency: 'eur' });

test('webhook: charge.refunded con un pendiente no escribe; al fallar consta solo el confirmado, en cualquier orden', async () => {
  const b = base();
  await evento(b, stripe([re('re_a', 500), re('re_b', 1500, 'pending')]), 'charge.refunded', cargoDevuelto);
  assert.deepEqual([devuelto(b), b.tablas.devoluciones.length], [[0, false], 0], 'la foto del evento (todo devuelto) no cuenta');
  const fallado = stripe([re('re_a', 500), re('re_b', 1500, 'failed')]);
  await evento(b, fallado, 'refund.failed', unReembolso('failed'));
  await evento(b, fallado, 'charge.refunded', cargoDevuelto); // atrasado
  await evento(b, fallado, 'charge.refund.updated', unReembolso('failed'));
  await evento(b, fallado, 'refund.failed', unReembolso('failed'));
  assert.deepEqual([devuelto(b), b.tablas.devoluciones.length], [[5, false], 1]);
  assert.deepEqual([b.v('v2').importe_devuelto, fallado.escritas.length], [0, 0]);
});

test('webhook: un pendiente que sale se apunta al llegar su actualización', async () => {
  const b = base();
  await evento(b, stripe([re('re_b', 2000, 'pending')]), 'charge.refunded', cargoDevuelto);
  assert.deepEqual(devuelto(b), [0, false]);
  await evento(b, stripe([re('re_b', 2000)]), 'charge.refund.updated', unReembolso('succeeded'));
  await evento(b, stripe([re('re_b', 2000)]), 'charge.refunded', cargoDevuelto);
  assert.deepEqual([devuelto(b), b.tablas.devoluciones.length], [[20, true], 1]);
});

test('webhook: la cuenta de otro estudio no toca esta venta', async () => {
  const b = base();
  await evento(b, stripe([re('re_a', 500)]), 'charge.refunded', cargoDevuelto, 'acct_2');
  assert.deepEqual([b.v('v1').importe_devuelto, b.v('v2').importe_devuelto], [0, 5]);
});
