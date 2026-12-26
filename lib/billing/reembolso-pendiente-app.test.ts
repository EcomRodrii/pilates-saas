import { test } from 'node:test';
import assert from 'node:assert/strict';
import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import { prepararCompraDePlan, pagadaTrasCobroCerrado } from './compra-plan-abierta-servidor.ts';
import { cobrosDeApp } from './cuota-un-solo-cobro-servidor.ts';
import { cerrarCobrosAnterioresDeCuota } from './cuota-un-solo-cobro.ts';
import { vigiaDeDevoluciones } from './devolucion-del-pago.ts';

// El cargo figura devuelto entero desde que se pide el reembolso, también si luego falla. Los tres estados, como
// los da Stripe: en marcha y hecho → `refunded: true`; fallido → `refunded: false` e importe devuelto 0.
type Caso = 'pendiente' | 'hecho' | 'fallido';
const AHORA = 1_780_000_000;
const CARGO: Record<Caso, object> = {
  pendiente: { refunded: true, amount: 5000, amount_refunded: 5000 },
  hecho: { refunded: true, amount: 5000, amount_refunded: 5000 },
  fallido: { refunded: false, amount: 5000, amount_refunded: 0 },
};
const ESTADO: Record<Caso, string> = { pendiente: 'pending', hecho: 'succeeded', fallido: 'failed' };

const cobro = (id: string, status: string, latest_charge: object | null = null) => ({
  id, status, latest_charge, client_secret: `${id}_secret_x`, created: AHORA, metadata: { origen: 'plan_web_embebido', studioId: 'st-1', socioId: 'so-1', planId: 'pl-1' },
}) as unknown as Stripe.PaymentIntent;

function stripeCon(caso: Caso) {
  const cobros = [cobro('pi_1', 'canceled'), cobro('pi_2', 'succeeded', CARGO[caso])];
  return {
    paymentIntents: { retrieve: async (id: string) => cobros.find((c) => c.id === id)! },
    refunds: { list: async () => ({ data: [{ status: ESTADO[caso], amount: 5000 }] }) },
    checkout: { sessions: { list: async function* () {}, expire: async () => ({}) } },
  } as unknown as Stripe;
}

/** Base de mentira: una compra abierta anclada a `pi_2`; `entregada` decide si existe su recibo. */
function base(entregada: boolean) {
  const fila = { id: 'cpa-1', estado: 'ABIERTA', plan_id: 'pl-1', codigo_descuento_id: null, importe_centimos: 5000, terminos_hash: null, payment_intent_id: 'pi_2', creado_en: new Date(AHORA * 1000).toISOString() };
  let cerrada = false;
  return {
    from: (tabla: string) => {
      let escritura: Record<string, unknown> | null = null;
      const lista = () => tabla === 'compras_plan_abiertas' && !cerrada ? [fila] : [];
      const uno = () => tabla === 'recibos' && entregada ? { id: 'r' } : null;
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'in', 'gte', 'order', 'not', 'is']) q[m] = () => q;
      q.insert = (v: Record<string, unknown>) => { escritura = { ...fila, ...v, payment_intent_id: null }; return q; };
      q.update = () => { cerrada = true; return q; };
      q.limit = async () => ({ data: lista(), error: null });
      q.maybeSingle = async () => ({ data: uno(), error: null });
      q.single = async () => ({ data: escritura, error: null });
      q.then = (ok: (v: unknown) => unknown) => ok({ data: lista(), error: null });
      return q;
    },
  } as unknown as SupabaseClient;
}

const contenido = { planId: 'pl-1', codigoDescuentoId: null, importeCentimos: 5000, terminosHash: null };
const comprar = (caso: Caso, entregada = false) => prepararCompraDePlan(base(entregada), stripeCon(caso), 'acct_1', {
  studioId: 'st-1', socioId: 'so-1', email: 'a@example.com', contenido, ahora: new Date(AHORA * 1000),
});

test('tienda: sin entregar, solo un reembolso completado deja abrir otro pago', async () => {
  assert.equal((await comprar('hecho')).tipo, 'crear');
  assert.equal((await comprar('fallido')).tipo, 'rechazo');
  const r = await comprar('pendiente');
  assert.equal(r.tipo, 'rechazo');
  assert.equal(r.tipo === 'rechazo' && r.status, 503, 'ni «pagado» ni «devuelto»');
});

test('tienda: ya entregado, un reembolso en marcha no impide comprar otro', async () => {
  assert.equal((await comprar('pendiente', true)).tipo, 'crear');
});

test('antes de vender: el cobro de la app con reembolso en marcha no se da por libre', async () => {
  const previo = async (caso: Caso) => {
    const stripe = stripeCon(caso);
    const vigia = vigiaDeDevoluciones(stripe, 'acct_1');
    const admin = {
      from: (tabla: string) => {
        const filas = tabla === 'compras_plan_abiertas' ? [{ id: 'cpa-1', plan_id: 'pl-1', payment_intent_id: 'pi_2', sesion_id: null }] : [];
        const q: Record<string, unknown> = {};
        for (const m of ['select', 'eq', 'in', 'gte', 'order', 'not', 'is', 'limit', 'neq', 'or', 'ilike']) q[m] = () => q;
        q.maybeSingle = async () => ({ data: null, error: null });
        q.then = (ok: (v: unknown) => unknown) => ok({ data: filas, error: null });
        return q;
      },
    } as unknown as SupabaseClient;
    return cerrarCobrosAnterioresDeCuota(stripe.checkout.sessions as never, admin, {
      devolucion: vigia.devolucion, cuenta: 'acct_1', studioId: 'st-1', planId: 'pl-1', socioId: 'so-1', emailVerificado: null,
      app: cobrosDeApp(admin, stripe, 'acct_1', 'st-1'), cobroActual: null, soloEstePlan: true,
    });
  };
  assert.equal(await previo('hecho'), 'libre');
  assert.equal(await previo('fallido'), 'ya-pagada');
  assert.equal(await previo('pendiente'), 'no-se-sabe');
});

test('la pantalla del cobro cerrado: con reembolso en marcha no se abre otro', async () => {
  const mirar = (caso: Caso) => pagadaTrasCobroCerrado(base(false), stripeCon(caso), 'acct_1', {
    studioId: 'st-1', socioId: 'so-1', email: 'a@example.com', planId: 'pl-1', secreto: 'pi_1_secret_x',
  });
  assert.equal(await mirar('hecho'), 'no');
  assert.equal(await mirar('fallido'), 'si');
  assert.equal(await mirar('pendiente'), 'no-se-sabe');
});
