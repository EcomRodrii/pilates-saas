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
  agotar: (p: { reciboId: string; studioId: string; ahoraISO: string }) => Promise<unknown>;
}

/**
 * Barrido diario: cierra los que se pagaron y no llegó el webhook, y aplica el impago a
 * los que vencieron la gracia. Sin la migración, no hace nada.
 */
export async function barrerConfirmacionesPendientes(
  admin: Pick<SupabaseClient, 'from'>,
  stripe: Pick<Stripe, 'paymentIntents'> | null,
  p: { studioId: string; cuenta: string | null; ahoraISO: string },
  deps: DependenciasBarrido,
): Promise<{ confirmados: number; agotados: number }> {
  const res = { confirmados: 0, agotados: 0 };
  const { data, error } = await admin.from('recibos')
    .select('id, fecha_vencimiento, stripe_payment_intent_id')
    .eq('studio_id', p.studioId).eq('estado', 'PENDIENTE')
    .not('confirmacion_pendiente_desde', 'is', null)
    .limit(200);
  if (error) {
    Sentry.captureMessage('[dunning] no se pudieron leer los pagos por confirmar', { level: 'warning', extra: { studioId: p.studioId, error: error.message } });
    return res;
  }
  for (const r of (data ?? []) as { id: string; fecha_vencimiento: string; stripe_payment_intent_id: string | null }[]) {
    let estado: string | null = null;
    if (r.stripe_payment_intent_id) {
      // Sin poder preguntar a Stripe no se da por impagado: mañana otra vez.
      if (!stripe || !p.cuenta) continue;
      try {
        estado = (await stripe.paymentIntents.retrieve(r.stripe_payment_intent_id, {}, { stripeAccount: p.cuenta })).status;
      } catch {
        continue;
      }
    }
    if (estado === 'succeeded') {
      await deps.confirmar({ reciboId: r.id, studioId: p.studioId, paymentIntentId: r.stripe_payment_intent_id as string });
      res.confirmados++;
    } else if (estado !== 'processing' && plazoConfirmacionAgotado(r.fecha_vencimiento, p.ahoraISO)) {
      // Se cancela el intento antes, para que no pueda completarse después del impago.
      if (r.stripe_payment_intent_id && estado !== 'canceled'
        && await cancelarPagoPorConfirmar(stripe!, p.cuenta!, r.stripe_payment_intent_id) !== 'CANCELADO') continue;
      await deps.agotar({ reciboId: r.id, studioId: p.studioId, ahoraISO: p.ahoraISO });
      res.agotados++;
    }
  }
  return res;
}
