// ─────────────────────────────────────────────────────────────────────────────
// El desenlace persistente del pago de una clase por SESIÓN de Checkout (Bizum y enlace de WhatsApp).
//
// El pago en la app abre su fila de `pagos_clase` al crear el cobro; la sesión hospedada no. Sin fila, si el
// proceso muere entre entregar y reservar no queda nada que reintentar: el recibo ya existe y el conciliador
// salta la sesión. Aquí se abre ANTES de entregar (webhook y conciliador, con el mismo id), y a partir de ahí
// manda lo de siempre: compare-and-set, tres intentos y desenlace terminal que no se vuelve a abrir.
//
// `pagador` lleva el id de la sesión a propósito: no compite con el índice de «un pago vivo por persona y clase»
// ni lo reutiliza nadie al abrir otro cobro. Solo nace de cobros que se están entregando: no repara los de antes.
// Imports relativos: lo importa `lib/inngest/conciliar-cobros.ts`.
// ─────────────────────────────────────────────────────────────────────────────
import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
import { esTablaQueFalta } from '../db/tabla-que-falta.ts';

export const idDePagoDeSesion = (sesionStripeId: string) => `pc-${sesionStripeId}`;

/** Con qué id nacieron el recibo y la suscripción de la fila: el de la sesión hospedada, o el del cobro. */
export const origenDeLaEntrega = (f: { referencia_stripe?: string | null; payment_intent_id: string | null }) =>
  f.referencia_stripe?.startsWith('cs_') ? f.referencia_stripe : f.payment_intent_id;

/** La fila de este pago de clase (la crea si no está). `null`: no es un pago de clase o no se pudo anotar. */
export async function abrirPagoDeClaseDeSesion(
  admin: SupabaseClient, studioId: string, s: Stripe.Checkout.Session,
): Promise<string | null> {
  const m = s.metadata ?? {};
  if (s.payment_status !== 'paid' || !m.sesionId || !m.planId || typeof s.payment_intent !== 'string') return null;
  const id = idDePagoDeSesion(s.id);
  const matricula = Math.max(0, Number(m.matriculaCentimos ?? 0) || 0);
  const creada = new Date((s.created ?? Math.floor(Date.now() / 1000)) * 1000).toISOString();
  try {
    const { error } = await admin.from('pagos_clase').insert({
      id, studio_id: studioId, pagador: `sesion:${s.id}`, socio_id: m.socioId ?? null,
      sesion_id: m.sesionId, plan_id: m.planId, spot_id: m.spotId ?? null,
      codigo_descuento_id: m.codigoDescuentoId ?? null,
      importe_centimos: Math.max(0, (s.amount_total ?? 0) - matricula), matricula_centimos: matricula,
      referencia_stripe: s.id, payment_intent_id: s.payment_intent,
      plaza_comprobada_en: creada, estado: 'ABIERTO',
    });
    // 23505 con este id: ya la abrió el otro camino (webhook o conciliador).
    if (!error || error.code === '23505') return id;
    if (!esTablaQueFalta(error)) {
      Sentry.captureMessage('[pago de clase] no se pudo anotar el pago de una sesión de Checkout', {
        level: 'error', tags: { area: 'cobros' }, extra: { studioId, sessionId: s.id, detalle: error.message },
      });
    }
  } catch (e) {
    Sentry.captureException(e instanceof Error ? e : new Error('anotar el pago de clase de una sesión'), {
      level: 'error', tags: { area: 'cobros' }, extra: { studioId, sessionId: s.id },
    });
  }
  return null;
}

/**
 * Deja la fila sin reintentos. Siempre COMPENSADA y con la suscripción entregada: es el único estado sobre el que
 * actúa la reversión de un reembolso o una disputa perdida (CANCELADO significaría que nadie pagó).
 */
export async function cerrarPagoDeClaseSinReserva(
  admin: SupabaseClient, studioId: string, id: string, porque: 'devuelto' | 'sin-entrega', suscripcionId: string | null = null,
): Promise<void> {
  await admin.rpc('registrar_resultado_pago_clase', {
    p_id: id, p_studio_id: studioId, p_estado: 'COMPENSADA',
    p_motivo: porque === 'devuelto' ? 'PAGADO_SIN_USAR' : 'ERROR', p_suscripcion_id: suscripcionId,
  });
}

/**
 * ¿Se devolvió ENTERO el cobro, o está disputado? Una devolución parcial (p. ej. solo la matrícula) no quita la
 * clase. Sin poder saberlo, `no-se-sabe`: no se reserva aún.
 */
export async function cobroDevuelto(
  stripe: Stripe, cuenta: string, paymentIntentId: string,
): Promise<'si' | 'disputado' | 'no' | 'no-se-sabe'> {
  try {
    const pi = await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ['latest_charge'] }, { stripeAccount: cuenta });
    const cargo = pi.latest_charge;
    if (typeof cargo !== 'object' || !cargo) return 'no';
    if (cargo.refunded) return 'si';
    return cargo.disputed ? 'disputado' : 'no';
  } catch { return 'no-se-sabe'; }
}

/** Disputado: no se reserva solo, y el mostrador se entera (la disputa puede ganarse y la clase sigue pagada). */
export async function avisarClaseSinReservarPorDisputa(
  admin: SupabaseClient, p: { studioId: string; sesionId: string; socioId: string; paymentIntentId: string },
): Promise<void> {
  const { emitirReservaPagadaSinPlaza } = await import('@/lib/notifications/emit');
  await emitirReservaPagadaSinPlaza(admin, { ...p, situacion: 'sin-reserva' });
}
