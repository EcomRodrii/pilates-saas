// Una sola forma de pagar a la vez la cuota de una persona (I-033). Dos pestañas eran dos sesiones de Stripe pagables
// y dos cargos, y la base solo admite entregar una. Antes de crear la sesión se mira que no haya una pagada y sin
// entregar (webhook que aún no ha llegado); después de crearla se caducan TODAS las demás de cuota de esa persona
// —cualquier plan mensual, cualquier código—, así que solo queda pagable la que se devuelve.
//
// Sin base de datos propia: la lista de sesiones la da Stripe. La identidad es la ficha verificada por la sesión o el
// correo confirmado con su código — nunca un correo escrito sin más, que dejaría caducar el pago de otra persona.

import type { SupabaseClient } from '@supabase/supabase-js';
import { idsDe } from './entregar-plan-comprado.ts';

export type CobroPrevio = 'libre' | 'ya-pagada' | 'no-se-sabe';

export interface SesionDeCuota {
  id: string;
  status?: string | null;
  payment_status?: string | null;
  customer_email?: string | null;
  metadata?: Record<string, string> | null;
}

export interface SesionesStripe {
  list(
    params: { status: 'open' | 'complete'; created: { gte: number }; limit: number },
    opciones: { stripeAccount: string },
  ): AsyncIterable<SesionDeCuota>;
  expire(id: string, params: undefined, opciones: { stripeAccount: string }): PromiseLike<unknown>;
  retrieve(id: string, params: undefined, opciones: { stripeAccount: string }): PromiseLike<SesionDeCuota>;
}

// Una sesión de Checkout vive como mucho 24 h.
const VIDA_SESION_S = 25 * 3600;
// Stripe las da de la más nueva a la más vieja: pasado el techo quedan sin mirar las antiguas, nunca las pestañas
// recientes. No se corta la venta por volumen: un estudio con muchos pagos se quedaría sin vender cuotas.
export const TECHO_SESIONES_DE_CUOTA = 1000;

export async function cerrarCobrosAnterioresDeCuota(
  sesiones: SesionesStripe,
  admin: SupabaseClient,
  p: {
    cuenta: string; studioId: string; planId: string; socioId: string | null; emailVerificado: string | null;
    /** La que se va a devolver a quien paga; `null` antes de crearla (entonces no se caduca nada). */
    sesionActual: string | null;
    ahoraMs?: number;
  },
): Promise<CobroPrevio> {
  if (!p.socioId && !p.emailVerificado) return 'libre';
  const opciones = { stripeAccount: p.cuenta };
  const created = { gte: Math.floor((p.ahoraMs ?? Date.now()) / 1000) - VIDA_SESION_S };
  const esSuya = (s: SesionDeCuota) => {
    const m = s.metadata ?? {};
    // `planId`: las sesiones abiertas antes de marcar las cuotas con `cuota`.
    if (s.id === p.sesionActual || m.studioId !== p.studioId || m.reciboId || (m.cuota !== '1' && m.planId !== p.planId)) return false;
    return p.socioId ? m.socioId === p.socioId : !m.socioId && s.customer_email?.toLowerCase() === p.emailVerificado;
  };
  const suyas = async (status: 'open' | 'complete') => {
    const out: SesionDeCuota[] = [];
    let vistas = 0;
    for await (const s of sesiones.list({ status, created, limit: 100 }, opciones)) {
      if (esSuya(s)) out.push(s);
      if (++vistas >= TECHO_SESIONES_DE_CUOTA) {
        console.warn('[cuota-un-solo-cobro] techo de sesiones alcanzado', p.cuenta, status);
        break;
      }
    }
    return out;
  };

  try {
    // Primero las abiertas: la que se pague entre medias sale después en la lista de completadas.
    if (p.sesionActual) {
      for (const s of await suyas('open')) {
        try {
          await sesiones.expire(s.id, undefined, opciones);
        } catch (e) {
          // Otra petición suya puede haberla caducado ya. Cualquier otra cosa: podría seguir pagable.
          if ((await sesiones.retrieve(s.id, undefined, opciones)).status !== 'expired') throw e;
        }
      }
    }

    for (const s of (await suyas('complete')).filter((x) => x.payment_status === 'paid')) {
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
