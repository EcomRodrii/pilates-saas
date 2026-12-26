import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barrerConfirmacionesPendientes, cancelarPagoPorConfirmar, marcarPendienteConfirmar } from './confirmacion-pago.ts';
import { plazoConfirmacionAgotado, ultimoDiaParaConfirmar } from './confirmacion-plazo.ts';
import { registrarFalloCobro } from './dunning-server.ts';
import { decidirMarcaHuerfana } from './cobro-off-session-marca.ts';

// Un recibo en memoria con los filtros que usa el código (eq / is / not).
function bd(fila: Record<string, unknown>) {
  const from = () => {
    const filtros: (() => boolean)[] = [];
    let cambios: Record<string, unknown> | null = null;
    const q: Record<string, unknown> = {
      update: (c: Record<string, unknown>) => { cambios = c; return q; },
      select: () => q,
      eq: (k: string, v: unknown) => { filtros.push(() => fila[k] === v); return q; },
      is: (k: string) => { filtros.push(() => fila[k] == null); return q; },
      not: (k: string) => { filtros.push(() => fila[k] != null); return q; },
      limit: () => q,
      in: (k: string, v: unknown[]) => { filtros.push(() => v.includes(fila[k])); return q; },
      maybeSingle: async () => ({ data: filtros.every((f) => f()) ? { ...fila } : null, error: null }),
      then: (ok: (r: unknown) => unknown) => {
        const vale = filtros.every((f) => f());
        if (vale && cambios) Object.assign(fila, cambios);
        return Promise.resolve({ data: vale ? [{ ...fila }] : [], error: null }).then(ok);
      },
    };
    return q;
  };
  return { from } as never;
}

const recibo = () => ({
  id: 'r1', studio_id: 's1', estado: 'PENDIENTE', fecha_vencimiento: '2026-03-01', intentos_reintento: 0,
  proximo_reintento: '2026-03-04', cobro_off_session_clave: 'k1', cobro_off_session_desde: 'x',
  stripe_payment_intent_id: null as string | null, confirmacion_pendiente_desde: null as string | null,
});
const marcar = (db: never, ahoraISO: string) => marcarPendienteConfirmar(db, { studioId: 's1', reciboId: 'r1', clave: 'k1', paymentIntentId: 'pi_1', ahoraISO });

test('marcar: sin intentos, sin reintento, con su pago; el aviso sale una vez y la fecha no se reinicia', async () => {
  const f = recibo();
  assert.deepEqual(await marcar(bd(f), 'A'), { ok: true, nuevo: true });
  assert.equal(f.proximo_reintento, null);
  assert.equal(f.cobro_off_session_clave, null);
  assert.equal(f.stripe_payment_intent_id, 'pi_1');
  assert.equal(f.intentos_reintento, 0);
  f.cobro_off_session_clave = 'k1';
  assert.deepEqual(await marcar(bd(f), 'B'), { ok: true, nuevo: false });
  assert.equal(f.confirmacion_pendiente_desde, 'A');
});

test('marcar: si el recibo ya no es de ese intento, no toca nada', async () => {
  const f = { ...recibo(), estado: 'COBRADO' };
  assert.deepEqual(await marcar(bd(f), 'A'), { ok: false });
  assert.equal(f.confirmacion_pendiente_desde, null);
});

test('gracia: 7 días desde el vencimiento, el séptimo incluido', () => {
  assert.equal(ultimoDiaParaConfirmar('2026-03-01'), '2026-03-08');
  assert.equal(plazoConfirmacionAgotado('2026-03-01', '2026-03-08T23:00:00Z'), false);
  assert.equal(plazoConfirmacionAgotado('2026-03-01', '2026-03-09T08:30:00Z'), true);
});

const stripeCon = (status: string, cancelable = true) => {
  const cancelados: string[] = [];
  return {
    cancelados,
    paymentIntents: {
      retrieve: async () => ({ status }),
      cancel: async (id: string) => { if (!cancelable) throw new Error('no'); cancelados.push(id); },
    },
  };
};

for (const [status, ahora, esperado, cancela] of [
  ['succeeded', '2026-03-02', { confirmados: 1, agotados: 0 }, false],
  ['requires_action', '2026-03-08', { confirmados: 0, agotados: 0 }, false],
  ['requires_action', '2026-03-09', { confirmados: 0, agotados: 1 }, true],
  ['processing', '2026-03-20', { confirmados: 0, agotados: 0 }, false],
] as const) {
  test(`barrido: ${status} el ${ahora}`, async () => {
    const f = { ...recibo(), cobro_off_session_clave: null, stripe_payment_intent_id: 'pi_1', confirmacion_pendiente_desde: 'A' };
    const stripe = stripeCon(status);
    const res = await barrerConfirmacionesPendientes(bd(f), stripe as never, { studioId: 's1', cuenta: 'acct', ahoraISO: ahora },
      { confirmar: async () => {}, agotar: async () => {} });
    assert.deepEqual(res, esperado);
    assert.equal(stripe.cancelados.length, cancela ? 1 : 0);
  });
}

test('antes de cobrar por otra vía: cancelado, con dinero o sin saberlo', async () => {
  assert.equal(await cancelarPagoPorConfirmar(stripeCon('requires_action') as never, 'a', 'pi'), 'CANCELADO');
  assert.equal(await cancelarPagoPorConfirmar(stripeCon('succeeded', false) as never, 'a', 'pi'), 'CON_DINERO');
  assert.equal(await cancelarPagoPorConfirmar(stripeCon('requires_action', false) as never, 'a', 'pi'), 'NO_SE_SABE');
});

test('conciliador: un 3DS sin resolver queda por confirmar, un rechazo se suelta', () => {
  const desde = '2026-03-01T08:00:00Z';
  const pi = (code: string) => ({
    id: 'pi_1', status: 'requires_payment_method', created: new Date(desde).getTime() / 1000,
    metadata: { reciboId: 'r1', origen: 'tarjeta_recibo' }, last_payment_error: { code },
  });
  const decidir = (code: string) => decidirMarcaHuerfana({ id: 'r1', estado: 'PENDIENTE', desde }, [pi(code)], new Date('2026-03-02T08:00:00Z')).tipo;
  assert.equal(decidir('authentication_required'), 'POR_CONFIRMAR');
  assert.equal(decidir('card_declined'), 'SOLTAR');
});

test('barrido: con la cuota cancelada sin reintentos no hay impago; se cancela el intento y se suelta', async () => {
  const f = { ...recibo(), cobro_off_session_clave: null, stripe_payment_intent_id: 'pi_1', confirmacion_pendiente_desde: 'A', tras_cancelar_cuota: 'SIN_REINTENTOS' };
  const stripe = stripeCon('requires_action');
  const res = await barrerConfirmacionesPendientes(bd(f), stripe as never, { studioId: 's1', cuenta: 'acct', ahoraISO: '2026-03-20' },
    { confirmar: async () => {}, agotar: async () => { throw new Error('no debe agotarse'); } });
  assert.deepEqual(res, { confirmados: 0, agotados: 0 });
  assert.equal(stripe.cancelados.length, 1);
  assert.equal(f.confirmacion_pendiente_desde, null);
  assert.equal(f.estado, 'PENDIENTE');
});

test('barrido: con otro pago en marcha no hay impago; con el enlace caducado sí', async () => {
  const agotados = async (extra: Record<string, unknown>, sesion = 'open') => {
    const f = { ...recibo(), cobro_off_session_clave: null, confirmacion_pendiente_desde: 'A', ...extra };
    const stripe = { ...stripeCon('requires_action'), checkout: { sessions: { retrieve: async () => ({ status: sesion }) } } };
    return (await barrerConfirmacionesPendientes(bd(f), stripe as never, { studioId: 's1', cuenta: 'acct', ahoraISO: '2026-03-20' },
      { confirmar: async () => {}, agotar: async () => {} })).agotados;
  };
  assert.equal(await agotados({ cobro_mostrador_pi: 'pi_m' }), 0);
  assert.equal(await agotados({ cobro_off_session_clave: 'k2' }), 0);
  assert.equal(await agotados({ checkout_session_id: 'cs' }, 'open'), 0);
  assert.equal(await agotados({ checkout_session_id: 'cs' }, 'complete'), 0);
  assert.equal(await agotados({ checkout_session_id: 'cs' }, 'expired'), 1);
});

test('barrido: un enlace abierto o un cobro del mostrador que empieza mientras se cancela no acaba en impago', async () => {
  for (const nuevo of [{ checkout_session_id: 'cs_nueva' }, { cobro_mostrador_pi: 'pi_m' }]) {
    const f: Record<string, unknown> = { ...recibo(), socio_id: null, suscripcion_id: null, cobro_off_session_clave: null, cobro_mostrador_pi: null,
      checkout_session_id: null, stripe_payment_intent_id: 'pi_1', confirmacion_pendiente_desde: 'A' };
    const stripe = { paymentIntents: { retrieve: async () => ({ status: 'requires_action' }), cancel: async () => { Object.assign(f, nuevo); } } };
    const db = bd(f);
    const res = await barrerConfirmacionesPendientes(db, stripe as never, { studioId: 's1', cuenta: 'acct', ahoraISO: '2026-03-20' },
      { confirmar: async () => {}, agotar: (p) => registrarFalloCobro({ admin: db, ...p, esSepa: false, agotado: true })
        // Bajo `node --test` Sentry no carga: llegar a su aviso es haber escrito 0 filas.
        .catch((e) => { assert.match(String(e), /captureMessage is not a function/); return null; }) });
    assert.equal(f.estado, 'PENDIENTE', JSON.stringify(nuevo));
    assert.equal(res.agotados, 0);
  }
});

test('barrido sin reintentos: si mientras cancela empieza otro cobro o cambia el intento, no borra la referencia', async () => {
  for (const nuevo of [{ stripe_payment_intent_id: 'pi_2' }, { checkout_session_id: 'cs_nueva' }, { cobro_mostrador_pi: 'pi_m' }, { cobro_off_session_clave: 'k2' }]) {
    const f: Record<string, unknown> = { ...recibo(), cobro_off_session_clave: null, cobro_mostrador_pi: null, checkout_session_id: null,
      stripe_payment_intent_id: 'pi_1', confirmacion_pendiente_desde: 'A', tras_cancelar_cuota: 'SIN_REINTENTOS' };
    const stripe = { paymentIntents: { retrieve: async () => ({ status: 'requires_action' }), cancel: async () => { Object.assign(f, nuevo); } } };
    await barrerConfirmacionesPendientes(bd(f), stripe as never, { studioId: 's1', cuenta: 'acct', ahoraISO: '2026-03-20' },
      { confirmar: async () => {}, agotar: async () => {} });
    assert.equal(f.confirmacion_pendiente_desde, 'A', JSON.stringify(nuevo));
    assert.equal(f.stripe_payment_intent_id, (nuevo as { stripe_payment_intent_id?: string }).stripe_payment_intent_id ?? 'pi_1');
  }
});

// Modo de prueba de Payments: con el plazo parado no se toca nada; al reanudarse, el mismo pago sigue su curso.
test('barrido: con el plazo parado no se cancela ni se da por impagado, y al reanudarse sí', async () => {
  const f = { ...recibo(), cobro_off_session_clave: null, stripe_payment_intent_id: 'pi_1', confirmacion_pendiente_desde: 'A' };
  const stripe = stripeCon('requires_action');
  let agotados = 0;
  const barrer = (plazoParado: boolean) => barrerConfirmacionesPendientes(bd(f), stripe as never,
    { studioId: 's1', cuenta: 'acct', ahoraISO: '2026-03-20', plazoParado }, { confirmar: async () => {}, agotar: async () => { agotados++; } });

  assert.deepEqual(await barrer(true), { confirmados: 0, agotados: 0 });
  assert.deepEqual([stripe.cancelados.length, agotados, f.stripe_payment_intent_id, f.confirmacion_pendiente_desde], [0, 0, 'pi_1', 'A']);

  assert.deepEqual(await barrer(false), { confirmados: 0, agotados: 1 });
  assert.deepEqual([stripe.cancelados.length, agotados], [1, 1]);
});

test('barrido: con el plazo parado, lo que ya se pagó se cierra igual', async () => {
  const f = { ...recibo(), cobro_off_session_clave: null, stripe_payment_intent_id: 'pi_1', confirmacion_pendiente_desde: 'A' };
  const res = await barrerConfirmacionesPendientes(bd(f), stripeCon('succeeded') as never,
    { studioId: 's1', cuenta: 'acct', ahoraISO: '2026-03-20', plazoParado: true }, { confirmar: async () => {}, agotar: async () => {} });
  assert.deepEqual(res, { confirmados: 1, agotados: 0 });
});
