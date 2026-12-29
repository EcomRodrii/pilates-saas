import 'server-only';
import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
import { cerrarCobrosAnterioresDeCuota, respuestaBonoYaPagado, type CobroPagado, type CobrosDeApp } from '@/lib/billing/cuota-un-solo-cobro';
import { MENSAJE_PAGO_SIN_COMPROBAR } from '@/lib/billing/pago-anterior';
import { vigiaDeDevoluciones, MENSAJE_DEVOLUCION_SIN_CONFIRMAR } from '@/lib/billing/devolucion-del-pago';
import { avisarCobroSinEntregar } from '@/lib/billing/entregar-plan-comprado';
import { cerrarCompraAnterior } from '@/lib/billing/compra-plan-abierta-servidor';
import { cerrarPagoDeClaseAbierto } from '@/lib/billing/pago-de-clase-servidor';
import type { FilaCompraPlan } from '@/lib/billing/compra-plan-abierta';

/** Leer y cerrar los cobros de cuota de la app, con los cierres que ya usa la app (plaza y matrícula incluidas). */
export function cobrosDeApp(admin: SupabaseClient, stripe: Stripe, stripeAccount: string, studioId: string): CobrosDeApp {
  return {
    async leer(piId) {
      const pi = await stripe.paymentIntents.retrieve(piId, { expand: ['latest_charge'] }, { stripeAccount });
      const cargo = pi.latest_charge;
      return { status: pi.status, reembolsado: !!cargo && typeof cargo === 'object' && cargo.refunded === true, importeCentimos: cargo && typeof cargo === 'object' ? cargo.amount : null, creado: pi.created };
    },
    cerrar(canal, filaId, piId) {
      return canal === 'clase'
        ? cerrarPagoDeClaseAbierto(admin, stripe, stripeAccount, studioId, filaId)
        : cerrarCompraAnterior(admin, stripe, stripeAccount, studioId,
          { id: filaId, payment_intent_id: piId } as FilaCompraPlan, { id: piId } as Stripe.PaymentIntent);
    },
  };
}

// Pasada una hora sin entregar, la entrega ha fallado: el conciliador horario no la ha sacado adelante.
const SEGUNDOS_AVISO_SIN_ENTREGAR = 3600;

/**
 * ¿Ya pagó este bono (app o web, con esta clase u otra) y aún no lo tiene? Se pregunta ANTES de mirar plaza, cupo o
 * matrícula y no crea ni cierra nada. La entrega la sacan el webhook y el conciliador, sin volver a cobrar.
 */
export async function bonoYaPagadoSinEntregar(admin: SupabaseClient, stripe: Stripe, p: {
  studioId: string; planId: string; socioId: string | null; emailVerificado: string | null; sesionClaseId: string | null;
  compraSinClase?: boolean;
}) {
  const { data, error } = await admin.from('studios').select('stripe_account_id').eq('id', p.studioId).maybeSingle();
  if (error) return { status: 503 as const, cuerpo: { error: MENSAJE_PAGO_SIN_COMPROBAR, codigo: 'error' } };
  const cuenta = (data?.stripe_account_id as string | null | undefined) ?? null;
  if (!cuenta) return null; // Sin Stripe conectado lo dice la ruta, más abajo.
  const encontrados: CobroPagado[] = [];
  const devoluciones = vigiaDeDevoluciones(stripe, cuenta);
  const previo = await cerrarCobrosAnterioresDeCuota(stripe.checkout.sessions, admin, {
    devolucion: devoluciones.devolucion,
    cuenta, studioId: p.studioId, planId: p.planId, socioId: p.socioId, emailVerificado: p.emailVerificado,
    app: cobrosDeApp(admin, stripe, cuenta, p.studioId), cobroActual: null, soloEstePlan: true,
    alEncontrarPagado: (c) => encontrados.push(c),
  });
  const pagado = encontrados[0] ?? null;
  if (pagado?.cobrado && pagado.creadoS && Date.now() / 1000 - pagado.creadoS > SEGUNDOS_AVISO_SIN_ENTREGAR) {
    // `?.`: un aviso que no se puede mandar nunca tumba la respuesta.
    Sentry.captureMessage?.('[un-solo-cobro] cobro pagado sin entregar bloquea la compra', {
      level: 'warning', tags: { modulo: 'un-solo-cobro', paso: 'sin-entregar' },
      extra: { studioId: p.studioId, planId: p.planId, canal: pagado.canal, referencia: pagado.referencia },
    });
  }
  // Por si la vigilancia diaria no llegó a avisar (solo mira 72 h). La clave del aviso es la misma: no se repite.
  if (pagado?.atascado) {
    await avisarCobroSinEntregar(admin,
      { studioId: p.studioId, planId: p.planId, sessionId: pagado.referencia, importeCobradoCentimos: pagado.importeCentimos ?? null },
      { ok: false, motivo: 'error' });
  }
  if (devoluciones.sinConfirmar()) return { status: 503 as const, cuerpo: { error: MENSAJE_DEVOLUCION_SIN_CONFIRMAR, codigo: 'error' } };
  return respuestaBonoYaPagado(previo, pagado, p.sesionClaseId, p.compraSinClase);
}
