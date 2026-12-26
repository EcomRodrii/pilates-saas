// Cobro que el banco exige confirmar (3DS). Ni cuenta intento ni cancela: se guarda el
// PaymentIntent, se paran los reintentos y lo confirma ella desde la app. Si vence la
// gracia sin pagar, se aplica el impago de siempre.

import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
import { plazoConfirmacionAgotado } from './confirmacion-plazo.ts';

/** PaymentIntent que ya no necesita nada de ella. */
export const PI_CON_DINERO = new Set(['succeeded', 'processing', 'requires_capture']);

/**
 * Deja el recibo «pendiente de confirmar» y suelta la marca del cobro, todo en el mismo
 * UPDATE. `false` = no se pudo (otro lo cambió, o falta la migración): el llamante sigue
 * como con cualquier rechazo. `nuevo` = primera vez, para avisarla una sola.
 */
export async function marcarPendienteConfirmar(
  admin: Pick<SupabaseClient, 'from'>,
  p: { studioId: string; reciboId: string; clave: string; paymentIntentId: string; ahoraISO: string },
): Promise<{ ok: false } | { ok: true; nuevo: boolean }> {
  const cambios = {
    stripe_payment_intent_id: p.paymentIntentId,
    proximo_reintento: null,
    cobro_off_session_clave: null,
    cobro_off_session_desde: null,
  };
  const actualizar = (extra: Record<string, unknown>, soloPrimera: boolean) => {
    let q = admin.from('recibos').update({ ...cambios, ...extra })
      .eq('id', p.reciboId).eq('studio_id', p.studioId).eq('estado', 'PENDIENTE').eq('cobro_off_session_clave', p.clave);
    if (soloPrimera) q = q.is('confirmacion_pendiente_desde', null);
    return q.select('id');
  };
  const primera = await actualizar({ confirmacion_pendiente_desde: p.ahoraISO }, true);
  if (!primera.error && primera.data?.length) return { ok: true, nuevo: true };
  const otra = primera.error ? primera : await actualizar({}, false);
  if (!otra.error && otra.data?.length) return { ok: true, nuevo: false };
  if (otra.error) Sentry.captureException(new Error(`pendiente de confirmar: ${otra.error.message}`), { tags: { area: 'cobros' } });
  return { ok: false };
}

/**
 * Antes de cobrar por otra vía (o de «usar otra tarjeta»): cancela el pago a medio
 * confirmar para que no pueda completarse después. `CON_DINERO` = ya entró o está
 * entrando: no se cobra otra vez.
 */
export async function cancelarPagoPorConfirmar(
  stripe: Pick<Stripe, 'paymentIntents'>,
  cuenta: string,
  paymentIntentId: string,
): Promise<'CANCELADO' | 'CON_DINERO' | 'NO_SE_SABE'> {
  const opciones = { stripeAccount: cuenta };
  try {
    await stripe.paymentIntents.cancel(paymentIntentId, {}, opciones);
    return 'CANCELADO';
  } catch {
    try {
      const { status } = await stripe.paymentIntents.retrieve(paymentIntentId, {}, opciones);
      if (status === 'canceled') return 'CANCELADO';
      return PI_CON_DINERO.has(status) ? 'CON_DINERO' : 'NO_SE_SABE';
    } catch {
      return 'NO_SE_SABE';
    }
  }
}

export interface DependenciasBarrido {
  confirmar: (p: { reciboId: string; studioId: string; paymentIntentId: string }) => Promise<unknown>;
  agotar: (p: { reciboId: string; studioId: string; ahoraISO: string; siSigue: { checkoutSessionId: string | null; paymentIntentId: string | null } }) => Promise<unknown>;
}

/**
 * Barrido diario: cierra los que se pagaron y no llegó el webhook, y aplica el impago a
 * los que vencieron la gracia. ⚠️ La migración va ANTES que el código.
 */
export async function barrerConfirmacionesPendientes(
  admin: Pick<SupabaseClient, 'from'>,
  stripe: Pick<Stripe, 'paymentIntents' | 'checkout'> | null,
  p: { studioId: string; cuenta: string | null; ahoraISO: string; plazoParado?: boolean },
  deps: DependenciasBarrido,
): Promise<{ confirmados: number; agotados: number }> {
  const res = { confirmados: 0, agotados: 0 };
  const { data, error } = await admin.from('recibos')
    .select('id, fecha_vencimiento, stripe_payment_intent_id, suscripcion_id, tras_cancelar_cuota, checkout_session_id, cobro_mostrador_pi, cobro_off_session_clave')
    .eq('studio_id', p.studioId).eq('estado', 'PENDIENTE')
    .not('confirmacion_pendiente_desde', 'is', null)
    .limit(200);
  if (error) {
    Sentry.captureMessage('[dunning] no se pudieron leer los pagos por confirmar', { level: 'warning', extra: { studioId: p.studioId, error: error.message } });
    return res;
  }
  type Fila = { id: string; fecha_vencimiento: string; stripe_payment_intent_id: string | null; suscripcion_id?: string | null; tras_cancelar_cuota?: string | null; checkout_session_id?: string | null; cobro_mostrador_pi?: string | null; cobro_off_session_clave?: string | null };
  const uno = async (r: Fila) => {
    let estado: string | null = null;
    if (r.stripe_payment_intent_id) {
      // Sin poder preguntar a Stripe no se da por impagado: mañana otra vez.
      if (!stripe || !p.cuenta) return;
      estado = (await stripe.paymentIntents.retrieve(r.stripe_payment_intent_id, {}, { stripeAccount: p.cuenta })).status;
    }
    if (estado === 'succeeded') {
      await deps.confirmar({ reciboId: r.id, studioId: p.studioId, paymentIntentId: r.stripe_payment_intent_id as string });
      res.confirmados++;
      return;
    }
    // Plazo parado: lo pagado se cierra igual, pero nada se cancela ni se da por impagado.
    if (p.plazoParado) return;
    // Se cancela el intento antes de soltar nada, para que no pueda completarse después.
    const cancelar = async () => !r.stripe_payment_intent_id || estado === 'canceled'
      || await cancelarPagoPorConfirmar(stripe!, p.cuenta!, r.stripe_payment_intent_id) === 'CANCELADO';
    if (estado === 'processing') return;
    // Cuota cancelada sin reintentos: no es un impago. Queda pendiente, sin espera.
    if (r.tras_cancelar_cuota === 'SIN_REINTENTOS') {
      if (await cancelar()) {
        // Solo si sigue siendo lo leído: un intento nuevo u otro cobro en marcha no se borran.
        const suelta = admin.from('recibos').update({ confirmacion_pendiente_desde: null, stripe_payment_intent_id: null })
          .eq('id', r.id).eq('studio_id', p.studioId).eq('estado', 'PENDIENTE')
          .is('cobro_mostrador_pi', null).is('cobro_off_session_clave', null);
        if (r.stripe_payment_intent_id) suelta.eq('stripe_payment_intent_id', r.stripe_payment_intent_id);
        else suelta.is('stripe_payment_intent_id', null);
        if (r.checkout_session_id) suelta.eq('checkout_session_id', r.checkout_session_id);
        else suelta.is('checkout_session_id', null);
        await suelta;
      }
      return;
    }
    if (!plazoConfirmacionAgotado(r.fecha_vencimiento, p.ahoraISO)) return;
    // Cuota en pausa: congelada, no se le aplica impago.
    if (r.suscripcion_id) {
      const { data: cuota, error: errCuota } = await admin.from('suscripciones')
        .select('estado').eq('id', r.suscripcion_id).eq('studio_id', p.studioId).maybeSingle();
      if (errCuota || cuota?.estado === 'PAUSADA') return;
    }
    // Con otro pago en marcha (datáfono, tarjeta guardada o enlace) no hay impago todavía.
    if (r.cobro_mostrador_pi || r.cobro_off_session_clave) return;
    if (r.checkout_session_id) {
      if (!stripe || !p.cuenta) return;
      const sesion = await stripe.checkout.sessions.retrieve(r.checkout_session_id, undefined, { stripeAccount: p.cuenta });
      if (sesion.status !== 'expired') return;
    }
    if (!(await cancelar())) return;
    const hecho = await deps.agotar({
      reciboId: r.id, studioId: p.studioId, ahoraISO: p.ahoraISO,
      siSigue: { checkoutSessionId: r.checkout_session_id ?? null, paymentIntentId: r.stripe_payment_intent_id },
    });
    if (hecho !== null) res.agotados++;
  };
  // Uno que falle no puede tumbar el barrido ni los cobros del día.
  for (const r of (data ?? []) as Fila[]) {
    try {
      await uno(r);
    } catch (e) {
      Sentry.captureException(e, { level: 'warning', tags: { area: 'cobros', tipo: 'pendiente-confirmar' }, extra: { reciboId: r.id } });
    }
  }
  return res;
}
