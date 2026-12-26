import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { esReciboDeDiferencia, reintentarVueltasPendientes, volverAlPlanAnterior } from './volver-plan-anterior.ts';

// Recibo sin ninguna marca de cobro abierta: se llega directo a la función de la base.
const base = (data: unknown, error: { code?: string; message: string } | null = null) => {
  const sinMarcas = { checkout_session_id: null, cobro_mostrador_pi: null, cobro_off_session_clave: null, stripe_payment_intent_id: null };
  const c: Record<string, unknown> = { eq: () => c, select: () => c, maybeSingle: async () => ({ data: sinMarcas, error: null }) };
  return { from: () => c, rpc: async () => ({ data, error }) } as unknown as SupabaseClient;
};
const pedir = (b: SupabaseClient) => volverAlPlanAnterior(b, { studioId: 'st', reciboId: 'rec-camb-sus-1' });

test('solo el recibo de diferencia entra por aquí', () => {
  assert.equal(esReciboDeDiferencia('rec-camb-sus-1'), true);
  assert.equal(esReciboDeDiferencia('rec-renov-sus-1-2027-01'), false);
});

test('vuelta hecha: se cancelan solo las reservas que dice la base', async () => {
  assert.deepEqual(await pedir(base({ vuelto: true, reservas: ['res-1'], sobre_cupo: true })), { que: 'vuelto', reservas: ['res-1'], sobreCupo: true });
});

test('sin periodo pagado o sin la función en la base: impago de siempre', async () => {
  assert.deepEqual(await pedir(base({ vuelto: false, motivo: 'periodo_terminado' })), { que: 'impago_normal', terminado: true });
  assert.deepEqual(await pedir(base(null, { code: 'PGRST202', message: 'no existe' })), { que: 'impago_normal' });
});

test('cualquier otra cosa no cancela nada: lo mira una persona', async () => {
  assert.deepEqual(await pedir(base({ vuelto: false, motivo: 'cobro_en_curso' })), { que: 'esperar' });
  for (const motivo of ['cambio_posterior', 'renovada', 'otro_cobro_pendiente', 'no_aplica']) {
    assert.equal((await pedir(base({ vuelto: false, motivo }))).que, 'revisar');
  }
  assert.equal((await pedir(base(null, { code: '57014', message: 'timeout' }))).que, 'revisar');
});

// Un admin de mentira: el recibo con las marcas dadas, la función de base de datos y la escritura que suelta la sesión.
function conMarcas(marcas: Record<string, string | null>) {
  const fila = { checkout_session_id: null, cobro_mostrador_pi: null, cobro_mostrador_checkout_session_id: null,
    cobro_off_session_clave: null, stripe_payment_intent_id: null, ...marcas };
  let llamadas = 0;
  const cadena = (cambios?: Record<string, unknown>) => {
    const c: Record<string, unknown> = {
      eq: () => c,
      maybeSingle: async () => ({ data: { ...fila }, error: null }),
      select: () => {
        if (!cambios) return c;
        Object.assign(fila, cambios);
        return Promise.resolve({ data: [{ id: 'x' }], error: null });
      },
    };
    return c;
  };
  const admin = {
    from: () => ({ select: () => cadena(), update: (v: Record<string, unknown>) => cadena(v) }),
    rpc: async () => { llamadas++; return { data: { vuelto: true, reservas: [] }, error: null }; },
  } as unknown as Parameters<typeof volverAlPlanAnterior>[0];
  return { admin, fila, llamadas: () => llamadas };
}
const stripe = (sesion: string, intento: string) => async () => ({
  tipo: 'listo', cuenta: 'cuenta-ficticia',
  stripe: { checkout: { sessions: { retrieve: async () => ({ status: sesion }) } }, paymentIntents: { retrieve: async () => ({ status: intento }) } },
}) as never;
const recibo = { studioId: 's', reciboId: 'rec-camb-a' };

for (const [nombre, marcas, sesion, intento] of [
  ['sesión abierta', { checkout_session_id: 'cs' }, 'open', 'canceled'],
  ['sesión pagada', { checkout_session_id: 'cs' }, 'complete', 'canceled'],
  ['cargo en proceso', { stripe_payment_intent_id: 'pi' }, 'expired', 'processing'],
  ['cargo ya cobrado', { stripe_payment_intent_id: 'pi' }, 'expired', 'succeeded'],
  ['cobro con tarjeta guardada en marcha', { cobro_off_session_clave: 'k' }, 'expired', 'canceled'],
  ['datáfono esperando', { cobro_mostrador_pi: 'pi_m' }, 'expired', 'canceled'],
] as const) {
  test(`cobro vivo (${nombre}): no se toca el plan`, async () => {
    const f = conMarcas(marcas);
    const r = await volverAlPlanAnterior(f.admin, recibo, { prepararStripe: stripe(sesion, intento), soltarMostrador: async () => {} });
    assert.deepEqual(r, { que: 'esperar' });
    assert.equal(f.llamadas(), 0);
  });
}

test('cobro abierto antiguo y ya muerto: se suelta la sesión caducada y entonces vuelve al plan anterior', async () => {
  const f = conMarcas({ checkout_session_id: 'cs', stripe_payment_intent_id: 'pi' });
  const r = await volverAlPlanAnterior(f.admin, recibo, { prepararStripe: stripe('expired', 'requires_payment_method') });
  assert.equal(r.que, 'vuelto');
  assert.equal(f.fila.checkout_session_id, null);
  assert.equal(f.llamadas(), 1);
});

test('sin poder preguntar a Stripe: se espera', async () => {
  const f = conMarcas({ checkout_session_id: 'cs' });
  const r = await volverAlPlanAnterior(f.admin, recibo, { prepararStripe: async () => ({ tipo: 'sin-consultar' }) });
  assert.deepEqual(r, { que: 'esperar' });
  assert.equal(f.llamadas(), 0);
});

test('sesión terminada sin pagar y con el cargo muerto: se suelta y vuelve', async () => {
  const f = conMarcas({ checkout_session_id: 'cs' });
  const prepararStripe = async () => ({
    tipo: 'listo', cuenta: 'cuenta-ficticia',
    stripe: {
      checkout: { sessions: { retrieve: async () => ({ status: 'complete', payment_status: 'unpaid', payment_intent: 'pi' }) } },
      paymentIntents: { retrieve: async () => ({ status: 'requires_payment_method' }) },
    },
  }) as never;
  assert.equal((await volverAlPlanAnterior(f.admin, recibo, { prepararStripe })).que, 'vuelto');
});

test('pasada diaria: reintenta las fallidas con cuota viva y repasa las recién anuladas; las muertas no', async () => {
  const pedidos: string[] = [];
  const sinMarcas = { checkout_session_id: null, cobro_mostrador_pi: null, cobro_off_session_clave: null, stripe_payment_intent_id: null };
  const admin = {
    from: (tabla: string) => {
      let estado = '';
      const c: Record<string, unknown> = {
        select: () => c, is: () => c, like: () => c, gte: () => c, order: () => c,
        eq: (col: string, v: string) => { if (col === 'estado') estado = v; return c; },
        maybeSingle: async () => ({ data: sinMarcas, error: null }),
        range: async () => ({ data: (estado === 'FALLIDO' ? ['rec-camb-viva', 'rec-camb-muerta'] : ['rec-camb-hecha'])
          .map((id) => ({ id, studio_id: 's' })), error: null }),
        in: () => tabla === 'suscripciones'
          ? { in: async () => ({ data: [{ id: 'sus-camb-viva' }], error: null }) } : c,
      };
      return c;
    },
    rpc: async (_n: string, p: { p_recibo_id: string }) => { pedidos.push(p.p_recibo_id); return { data: { vuelto: true, reservas: [] }, error: null }; },
  } as unknown as Parameters<typeof reintentarVueltasPendientes>[0];
  assert.deepEqual(await reintentarVueltasPendientes(admin), { revisadas: 2 });
  assert.deepEqual(pedidos, ['rec-camb-viva', 'rec-camb-hecha']);
});
