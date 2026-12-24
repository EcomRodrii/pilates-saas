// Una sola forma de pagar a la vez la cuota de una persona (I-033). Dos pestañas abiertas en minutos distintos eran
// dos sesiones de Stripe pagables y dos cargos, y la base solo admite entregar una. Antes de abrir otra se caducan las
// anteriores, y si una ya está pagada y sin entregar (webhook que aún no ha llegado) no se abre nada.
//
// Sin base de datos propia: la lista de sesiones la da Stripe. La identidad es la ficha verificada por la sesión o el
// correo confirmado con su código — nunca un correo escrito sin más, que dejaría caducar el pago de otra persona.

import type { SupabaseClient } from '@supabase/supabase-js';
import { idsDe } from './entregar-plan-comprado.ts';

export type CobroPrevio = 'libre' | 'ya-pagada' | 'no-se-sabe';

export interface SesionDeCuota {
  id: string;
  /** Segundos, como los da Stripe. */
  created: number;
  payment_status?: string | null;
  customer_email?: string | null;
  metadata?: Record<string, string> | null;
}

export interface SesionesStripe {
  list(
    params: { status: 'open' | 'complete'; created: { gte: number }; limit: number },
    opciones: { stripeAccount: string },
  ): PromiseLike<{ data: SesionDeCuota[]; has_more?: boolean }>;
  expire(id: string, params: undefined, opciones: { stripeAccount: string }): PromiseLike<unknown>;
}

// Una sesión de Checkout vive como mucho 24 h.
const VIDA_SESION_S = 25 * 3600;

export async function cerrarCobrosAnterioresDeCuota(
  sesiones: SesionesStripe,
  admin: SupabaseClient,
  p: { cuenta: string; studioId: string; planId: string; socioId: string | null; emailVerificado: string | null; ahoraMs?: number },
): Promise<CobroPrevio> {
  if (!p.socioId && !p.emailVerificado) return 'libre';
  const ahoraMs = p.ahoraMs ?? Date.now();
  const opciones = { stripeAccount: p.cuenta };
  const created = { gte: Math.floor(ahoraMs / 1000) - VIDA_SESION_S };
  const esSuya = (s: SesionDeCuota) => {
    const m = s.metadata ?? {};
    if (m.studioId !== p.studioId || m.planId !== p.planId || m.reciboId) return false;
    return p.socioId ? m.socioId === p.socioId : !m.socioId && s.customer_email?.toLowerCase() === p.emailVerificado;
  };

  try {
    // Primero las abiertas: la que se pague entre medias sale después en la lista de completadas.
    const abiertas = await sesiones.list({ status: 'open', created, limit: 100 }, opciones);
    if (abiertas.has_more) return 'no-se-sabe';
    for (const s of abiertas.data.filter(esSuya)) {
      // La de este mismo minuto es la del doble clic: la clave de idempotencia ya devuelve esa misma.
      if (Math.floor(s.created / 60) >= Math.floor(ahoraMs / 60000)) continue;
      // Si no se deja caducar (se acaba de pagar, o Stripe falla), no se abre otra: el `catch` de abajo.
      await sesiones.expire(s.id, undefined, opciones);
    }

    const completas = await sesiones.list({ status: 'complete', created, limit: 100 }, opciones);
    if (completas.has_more) return 'no-se-sabe';
    for (const s of completas.data.filter((x) => esSuya(x) && x.payment_status === 'paid')) {
      // Con recibo ya se entregó (o quedó apuntada para revisar): decide la regla de sus cuotas, no esta.
      const { data, error } = await admin.from('recibos').select('id')
        .eq('id', idsDe(s.id).reciboId).eq('studio_id', p.studioId).maybeSingle();
      if (error) return 'no-se-sabe';
      if (!data) return 'ya-pagada';
    }
    return 'libre';
  } catch (e) {
    console.error('[cuota-un-solo-cobro]', e instanceof Error ? e.message : e);
    return 'no-se-sabe';
  }
}
