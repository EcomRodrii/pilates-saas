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

/**
 * ¿La primera factura de la suscripción sigue sin cobrarse? Requiere `latest_invoice` expandida.
 * Abierta, anulada o incobrable no da plan (una de importe 0 ya llega `paid`). Para concederlo
 * sin cobro hay que decirlo: metadata `activarSinCobro: 'si'` en la suscripción, puesta a mano.
 */
export function primerPagoSinConfirmar(sub: Pick<Stripe.Subscription, 'status' | 'latest_invoice'> & { metadata?: Stripe.Metadata | null }): boolean {
  const factura = sub.latest_invoice;
  if (factura && typeof factura === 'object') {
    if (factura.billing_reason !== 'subscription_create' || factura.status === 'paid') return false;
    return !(sub.metadata?.activarSinCobro === 'si' && (sub.status === 'active' || sub.status === 'trialing'));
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

/**
 * Primer pago sin confirmar: se anota como pendiente y no se toca plan, estado, complementos
 * ni `subscription_evento_en`. `false` = la fila ya tiene esta suscripción como suya (se
 * activó, o es de antes): sigue el flujo normal. Si la fila cambia entre leer y escribir,
 * lanza: Stripe reintenta el evento y se decide con lo que haya entonces.
 */
export async function anotarPagoPendiente(
  admin: Pick<SupabaseClient, 'from'>,
  stripe: Pick<Stripe, 'subscriptions'>,
  sub: Stripe.Subscription,
): Promise<boolean> {
  const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer.id;
  const cadenaId = sub.metadata?.cadenaId ?? null;
  const studioId = sub.metadata?.studioId ?? null;
  const tablas = cadenaId ? ['cadenas'] as const : studioId ? ['studios'] as const : ['studios', 'cadenas'] as const;
  const factura = sub.latest_invoice;
  for (const tabla of tablas) {
    const id = tabla === 'cadenas' ? cadenaId : studioId;
    const { data, error } = await admin.from(tabla)
      .select('id, subscription_id, subscription_status, suscripcion_pendiente_id')
      .eq(id ? 'id' : 'stripe_customer_id', id ?? customerId).maybeSingle();
    if (error) throw new Error(`leer ${tabla}: ${error.message}`);
    if (!data) continue;
    // Suya ya. Una foto `incomplete` atrasada (llega tras activarse) no la pisa.
    if (data.subscription_id === sub.id) return sub.status === 'incomplete' && data.subscription_status !== 'incomplete';
    if (pendienteTerminado(sub.status)) {
      await olvidarPagoPendiente(admin, tabla, sub.id);
      return true;
    }
    const otra = data.suscripcion_pendiente_id as string | null;
    if (otra && otra !== sub.id) {
      // Un evento tardío de una anterior no pisa la marca de otra más nueva que sigue viva.
      const previa = await stripe.subscriptions.retrieve(otra);
      if (!pendienteTerminado(previa.status) && previa.created > sub.created) return true;
    }
    const cambio = admin.from(tabla).update({
      suscripcion_pendiente_id: sub.id,
      factura_pendiente_id: typeof factura === 'string' ? factura : factura?.id ?? null,
    }).eq('id', data.id).or(`subscription_id.is.null,subscription_id.neq.${sub.id}`);
    const { data: filas, error: e2 } = await (otra
      ? cambio.eq('suscripcion_pendiente_id', otra)
      : cambio.is('suscripcion_pendiente_id', null)).select('id');
    if (e2) throw new Error(`anotar pago pendiente: ${e2.message}`);
    if (!filas?.length) throw new Error('anotar pago pendiente: la fila cambió entre medias');
    return true;
  }
  return true;
}

/**
 * Mientras la suscripción siga anotada como pendiente manda su PRIMERA factura, aunque ya haya
 * otra más nueva: una renovación no convierte en pagado un alta que nunca se cobró.
 */
export async function conLaPrimeraFactura(
  admin: Pick<SupabaseClient, 'from'>,
  stripe: Pick<Stripe, 'invoices'>,
  sub: Stripe.Subscription,
): Promise<Stripe.Subscription> {
  for (const tabla of ['studios', 'cadenas'] as const) {
    const { data, error } = await admin.from(tabla)
      .select('factura_pendiente_id').eq('suscripcion_pendiente_id', sub.id).limit(1).maybeSingle();
    if (error) throw new Error(`leer ${tabla}: ${error.message}`);
    const id = data?.factura_pendiente_id as string | null | undefined;
    if (!id) continue;
    const actual = sub.latest_invoice;
    if ((typeof actual === 'string' ? actual : actual?.id) === id) return sub;
    return { ...sub, latest_invoice: await stripe.invoices.retrieve(id) } as Stripe.Subscription;
  }
  return sub;
}

export type DecisionCompletarPago =
  | { tipo: 'olvidar' }
  /** Cobrada pero sin aplicar (webhook perdido): no se olvida, se pide a Stripe que avise otra vez. */
  | { tipo: 'activando' }
  | { tipo: 'pagar'; url: string }
  | { tipo: 'anulado' }
  | { tipo: 'procesando' };

export function decidirCompletarPago(
  sub: Parameters<typeof primerPagoSinConfirmar>[0],
  aplicada: boolean,
): DecisionCompletarPago {
  if (pendienteTerminado(sub.status)) return { tipo: 'olvidar' };
  if (!primerPagoSinConfirmar(sub)) return { tipo: aplicada ? 'olvidar' : 'activando' };
  const factura = sub.latest_invoice;
  if (!factura || typeof factura !== 'object') return { tipo: 'procesando' };
  if (factura.status === 'void' || factura.status === 'uncollectible') return { tipo: 'anulado' };
  return factura.status === 'open' && factura.hosted_invoice_url
    ? { tipo: 'pagar', url: factura.hosted_invoice_url }
    : { tipo: 'procesando' };
}
