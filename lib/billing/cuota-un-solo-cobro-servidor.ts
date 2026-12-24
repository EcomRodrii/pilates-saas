import 'server-only';
import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { CobrosDeApp } from '@/lib/billing/cuota-un-solo-cobro';
import { cerrarCompraAnterior } from '@/lib/billing/compra-plan-abierta-servidor';
import { cerrarPagoDeClaseAbierto } from '@/lib/billing/pago-de-clase-servidor';
import type { FilaCompraPlan } from '@/lib/billing/compra-plan-abierta';

/** Leer y cerrar los cobros de cuota de la app, con los cierres que ya usa la app (plaza y matrícula incluidas). */
export function cobrosDeApp(admin: SupabaseClient, stripe: Stripe, stripeAccount: string, studioId: string): CobrosDeApp {
  return {
    async leer(piId) {
      const pi = await stripe.paymentIntents.retrieve(piId, { expand: ['latest_charge'] }, { stripeAccount });
      const cargo = pi.latest_charge;
      return { status: pi.status, reembolsado: !!cargo && typeof cargo === 'object' && cargo.refunded === true };
    },
    cerrar(canal, filaId, piId) {
      return canal === 'clase'
        ? cerrarPagoDeClaseAbierto(admin, stripe, stripeAccount, studioId, filaId)
        : cerrarCompraAnterior(admin, stripe, stripeAccount, studioId,
          { id: filaId, payment_intent_id: piId } as FilaCompraPlan, { id: piId } as Stripe.PaymentIntent);
    },
  };
}
