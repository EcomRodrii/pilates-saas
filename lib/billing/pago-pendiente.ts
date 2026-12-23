// Primer pago de una suscripción al SaaS sin confirmar (3DS, adeudo en curso, abandono).
//
// Hasta que ese pago se cobra, la suscripción NO da ni quita nada: el estudio conserva
// exactamente su plan y su estado (también el gratis, abierto o cerrado). Solo se anota
// cuál está pendiente, para ofrecer «Completar pago». El bloqueo de una segunda
// contratación no depende de esto: se pregunta a Stripe (checkout-saas-previo.ts).

import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';

export const MENSAJE_PAGO_PENDIENTE = 'Tienes un primer pago sin completar. Termínalo con «Completar pago» antes de contratar otro plan.';

/** ¿La primera factura de la suscripción sigue sin cobrarse? Requiere `latest_invoice` expandida. */
export function primerPagoSinConfirmar(sub: Pick<Stripe.Subscription, 'status' | 'latest_invoice'>): boolean {
  const factura = sub.latest_invoice;
  if (factura && typeof factura === 'object') {
    if (factura.billing_reason !== 'subscription_create' || factura.status === 'paid') return false;
    // Anulada o dada por perdida con la suscripción viva: alguien lo decidió en Stripe; no se retiene el plan.
    if (factura.status !== 'open' && factura.status !== 'draft' && ['active', 'trialing', 'past_due'].includes(sub.status)) return false;
    return true;
  }
  return sub.status === 'incomplete' || sub.status === 'incomplete_expired';
}

/** Sin cobro posible: ya se puede volver a contratar. */
export function pendienteTerminado(estado: string): boolean {
  return estado === 'incomplete_expired' || estado === 'canceled';
}

export type TablaPlan = 'studios' | 'cadenas';

/** Quita la marca de «pendiente» de esa suscripción. Best-effort: nunca decide un cobro. */
export async function olvidarPagoPendiente(admin: Pick<SupabaseClient, 'from'>, tabla: TablaPlan, subscriptionId: string): Promise<void> {
  const { error } = await admin.from(tabla)
    .update({ suscripcion_pendiente_id: null, factura_pendiente_id: null })
    .eq('suscripcion_pendiente_id', subscriptionId);
  if (error) Sentry.captureException(new Error(`pago pendiente (${tabla}): ${error.message}`), { tags: { area: 'billing' } });
}
