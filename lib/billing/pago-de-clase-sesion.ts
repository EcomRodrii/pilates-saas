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
import type { ChargeReembolsado, ResultadoProcesado } from './procesar-reembolso.ts';
import { reservarClasePagada } from './reservar-clase-pagada.ts';
import { idsDe } from './ids-compra.ts';

export const idDePagoDeSesion = (sesionStripeId: string) => `pc-${sesionStripeId}`;

/** Con qué id nacieron el recibo y la suscripción de la fila: el de la sesión hospedada, o el del cobro. */
export const origenDeLaEntrega = (f: { referencia_stripe?: string | null; payment_intent_id: string | null }) =>
  f.referencia_stripe?.startsWith('cs_') ? f.referencia_stripe : f.payment_intent_id;

/** `ok: false`: no quedó anotado y NO se puede entregar todavía (sin fila, una caída dejaría el cobro sin clase). */
export type RegistroDePago = { ok: true; id: string | null } | { ok: false; detalle: string };

const INTENTOS_DE_REGISTRO = 3;

/** La fila de este pago de clase (la crea si no está). `id: null`: no es un pago de clase (o no hay tabla). */
export async function abrirPagoDeClaseDeSesion(
  admin: SupabaseClient, studioId: string, s: Stripe.Checkout.Session, esperaMs = 250,
): Promise<RegistroDePago> {
  const m = s.metadata ?? {};
  const pi = typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent?.id;
  if (s.payment_status !== 'paid' || !m.sesionId || !m.planId || !pi) return { ok: true, id: null };
  const id = idDePagoDeSesion(s.id);
  const matricula = Math.max(0, Math.round(Number(m.matriculaCentimos ?? 0)) || 0);
  const fila = {
    id, studio_id: studioId, pagador: `sesion:${s.id}`, socio_id: (m.socioId ?? null) as string | null,
    sesion_id: m.sesionId, plan_id: m.planId, spot_id: m.spotId ?? null,
    codigo_descuento_id: m.codigoDescuentoId ?? null,
    importe_centimos: Math.max(0, (s.amount_total ?? 0) - matricula), matricula_centimos: matricula,
    referencia_stripe: s.id, payment_intent_id: pi,
    plaza_comprobada_en: new Date((s.created ?? Math.floor(Date.now() / 1000)) * 1000).toISOString(), estado: 'ABIERTO',
  };
  let detalle = '';
  for (let intento = 1; intento <= INTENTOS_DE_REGISTRO; intento++) {
    try {
      const { error } = await admin.from('pagos_clase').insert(fila);
      if (!error) return { ok: true, id };
      if (esTablaQueFalta(error)) return { ok: true, id: null };
      detalle = error.message;
      if (error.code === '23505') {
        // La abrió el otro camino, o un intento anterior cuya respuesta se perdió. Solo vale si la fila ESTÁ.
        const { data } = await admin.from('pagos_clase').select('id').eq('payment_intent_id', pi).eq('studio_id', studioId).maybeSingle();
        if (data) return { ok: true, id: data.id as string };
      }
      // La ficha ya no existe: la fila vale igual sin ella (la socia sale del recibo de la entrega).
      if (error.code === '23503') fila.socio_id = null;
    } catch (e) {
      detalle = e instanceof Error ? e.message : String(e);
    }
    if (intento < INTENTOS_DE_REGISTRO) await new Promise((r) => setTimeout(r, esperaMs * intento));
  }
  try {
    Sentry.captureMessage('[pago de clase] no se pudo anotar el pago: NO se entrega todavía', {
      level: 'error', tags: { area: 'cobros', tipo: 'pago-clase-sin-registro' }, extra: { studioId, sessionId: s.id, detalle },
    });
  } catch { /* sin Sentry */ }
  return { ok: false, detalle };
}

/**
 * Deja la fila sin reintentos. Siempre COMPENSADA y con la suscripción entregada: es el único estado sobre el que
 * actúa la reversión (CANCELADO significaría que nadie pagó). `false`: no se escribió; se reintenta.
 */
export async function cerrarPagoDeClaseSinReserva(
  admin: SupabaseClient, studioId: string, id: string, porque: 'devuelto' | 'sin-entrega', suscripcionId: string | null = null,
): Promise<boolean> {
  const { error } = await admin.rpc('registrar_resultado_pago_clase', {
    p_id: id, p_studio_id: studioId, p_estado: 'COMPENSADA',
    p_motivo: porque === 'devuelto' ? 'PAGADO_SIN_USAR' : 'ERROR', p_suscripcion_id: suscripcionId,
  });
  return !error;
}

/**
 * Qué pasó con el cobro. Una devolución parcial (p. ej. solo la matrícula) no quita la clase. Una disputa abierta
 * se espera: si se gana, la clase sigue pagada; si se pierde, es dinero devuelto.
 */
export type EstadoDelCobro =
  | { tipo: 'vivo' } | { tipo: 'disputado' } | { tipo: 'no-se-sabe' }
  | { tipo: 'devuelto'; pi: Stripe.PaymentIntent; cargo: Stripe.Charge }
  | { tipo: 'perdida'; pi: Stripe.PaymentIntent; cargo: Stripe.Charge; disputa: Stripe.Dispute };

export async function estadoDelCobro(stripe: Stripe, cuenta: string | undefined, paymentIntentId: string): Promise<EstadoDelCobro> {
  try {
    const opciones = cuenta ? { stripeAccount: cuenta } : undefined; // sin cuenta: la de la plataforma
    const pi = await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ['latest_charge'] }, opciones);
    const cargo = pi.latest_charge;
    if (typeof cargo !== 'object' || !cargo) return { tipo: 'vivo' };
    if (cargo.refunded) return { tipo: 'devuelto', pi, cargo };
    if (!cargo.disputed) return { tipo: 'vivo' };
    const { data } = await stripe.disputes.list({ payment_intent: paymentIntentId, limit: 100 }, opciones);
    if (!data.length || data.some((d) => !['won', 'warning_closed', 'lost'].includes(d.status))) return { tipo: 'disputado' };
    // Perder por menos de lo cobrado es como una devolución parcial: no quita la clase.
    const perdidas = data.filter((d) => d.status === 'lost');
    const perdido = perdidas.reduce((n, d) => n + (d.amount ?? 0), 0);
    return perdidas.length && perdido >= (cargo.amount ?? 0) ? { tipo: 'perdida', pi, cargo, disputa: perdidas[0] } : { tipo: 'vivo' };
  } catch { return { tipo: 'no-se-sabe' }; }
}

/**
 * El dinero ya no está: lo anota y revierte lo comprado el MISMO dueño que usan el webhook y los conciliadores de
 * reembolsos (idempotente). Llamar con la fila ya COMPENSADA, o la reversión no la ve.
 */
export async function recuperarCobroDevuelto(
  admin: SupabaseClient, stripe: Stripe, cuenta: string | undefined, studioId: string, reciboId: string,
  e: Extract<EstadoDelCobro, { tipo: 'devuelto' | 'perdida' }>, reciboMatriculaId?: string | null,
): Promise<ResultadoProcesado> {
  const { procesarChargeRefunded, procesarDisputeClosed } = await import('./procesar-reembolso.ts');
  if (e.tipo === 'perdida') {
    return procesarDisputeClosed(admin, {
      studioId, reciboId, disputeStatus: 'lost', disputeId: e.disputa.id, chargeId: e.cargo.id,
      amount: e.disputa.amount ?? null, paymentIntentId: e.pi.id, fuente: 'conciliador',
    });
  }
  const { reembolsosDelCargoConfirmados } = await import('./revertir-compra-de-clase.ts');
  const charge: ChargeReembolsado = {
    id: e.cargo.id, refunded: true, amount: e.cargo.amount ?? null, amountRefunded: e.cargo.amount_refunded ?? null,
  };
  return procesarChargeRefunded(admin, {
    studioId, reciboId, charge, paymentIntentId: e.pi.id, fuente: 'conciliador',
    reciboMatriculaId: reciboMatriculaId ?? e.pi.metadata?.reciboMatriculaId ?? null, origenPi: e.pi.metadata?.origen,
    reembolsosConfirmados: await reembolsosDelCargoConfirmados(stripe, e.cargo.id, cuenta as string),
  });
}

/** Disputa abierta: no se reserva solo, y el mostrador se entera (una vez: el aviso se deduplica). */
export async function avisarClaseSinReservarPorDisputa(
  admin: SupabaseClient, p: { studioId: string; sesionId: string; socioId: string; paymentIntentId: string },
): Promise<void> {
  const { emitirReservaPagadaSinPlaza } = await import('../notifications/emit.ts');
  await emitirReservaPagadaSinPlaza(admin, { ...p, situacion: 'sin-reserva' });
}

/**
 * La ÚNICA puerta a reservar la clase de un cobro ya entregado (webhook, conciliador y barrido): antes mira qué
 * pasó con el dinero, porque la devolución o la disputa pueden haber llegado ANTES que la compra, cuando aún no
 * había recibo que anotar. Devuelto o disputa perdida: sin clase y se revierte. Disputa abierta: espera y avisa.
 * Sin poder saberlo, con fila se deja al barrido; sin fila se reserva (no habría otra ocasión). Nunca lanza.
 */
export async function reservarClaseSiElCobroSigue(
  admin: SupabaseClient, stripe: Stripe, cuenta: string | undefined,
  p: Parameters<typeof reservarClasePagada>[1] & { reciboId: string; reciboMatriculaId?: string | null },
): Promise<EstadoDelCobro['tipo']> {
  const { reciboId, reciboMatriculaId, ...reserva } = p;
  const pi = p.paymentIntentId;
  const cobro: EstadoDelCobro = pi ? await estadoDelCobro(stripe, cuenta, pi) : { tipo: 'vivo' };
  try {
    if (cobro.tipo === 'vivo' || (cobro.tipo === 'no-se-sabe' && !p.pagoClaseId)) {
      await reservarClasePagada(admin, reserva);
      return 'vivo';
    }
    if (cobro.tipo === 'disputado' && pi) {
      // Una reentrega del evento con la plaza ya dada no avisa de que falta.
      const { data: hecha } = await admin.from('reservas').select('id')
        .eq('id', idsDe(pi).reservaId).eq('studio_id', p.studioId).maybeSingle();
      if (!hecha) await avisarClaseSinReservarPorDisputa(admin, { studioId: p.studioId, sesionId: p.sesionId, socioId: p.socioId, paymentIntentId: pi });
    }
    if (cobro.tipo === 'devuelto' || cobro.tipo === 'perdida') {
      // Primero la fila: la reversión solo actúa sobre COMPENSADA. Si algo falla, el barrido lo retoma.
      if (!p.pagoClaseId || await cerrarPagoDeClaseSinReserva(admin, p.studioId, p.pagoClaseId, 'devuelto', p.suscripcionEntregadaId ?? null)) {
        await recuperarCobroDevuelto(admin, stripe, cuenta, p.studioId, reciboId, cobro, reciboMatriculaId);
      }
    }
  } catch (e) {
    try {
      Sentry.captureException(e instanceof Error ? e : new Error('reservar la clase pagada'), {
        level: 'error', tags: { area: 'cobros', tipo: 'pago-clase-sin-plaza' }, extra: { studioId: p.studioId, sesionId: p.sesionId },
      });
    } catch { /* sin Sentry */ }
  }
  return cobro.tipo;
}
