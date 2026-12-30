// Qué queda de lo que se pagó por una reserva (`res-web-…`) que se ha quedado sin plaza. Solo lee: devolver el dinero o darle
// otra clase lo decide el estudio, a mano (decisión del fundador, 30-dic-2026).
//
// Se busca por el COBRO, no por el nombre de los ids. Desde la web, la reserva, el recibo y el plan llevan el id del cobro;
// con Bizum o el enlace de WhatsApp el recibo y el plan llevan el de la sesión de pago de Stripe, y por el nombre no se
// encontraban: nadie se enteraba. Sin `@/`, para probarlo contra una base de verdad.
import type { SupabaseClient } from '@supabase/supabase-js';
import { decidirCierreDeEspera, pagoDeReservaWeb, suscripcionDeReservaWeb, type CierreDeEspera } from './esperas-sin-plaza.ts';

export interface PagoDeLaReserva extends CierreDeEspera {
  /** El cobro, si hay recibo suyo: es lo que distingue este aviso del de otro pago de la misma clase. */
  paymentIntentId: string | null;
  /** `suscripciones.fecha_fin`: hasta cuándo puede usar lo que compró. */
  fechaFin: string | null;
}

/** `null`: no nació de un pago. Lanza si no se puede leer: no es lo mismo que «no queda nada». */
export async function pagoDeLaReserva(
  admin: SupabaseClient, r: { id: string; studio_id: string; socio_id: string },
): Promise<PagoDeLaReserva | null> {
  const cobro = pagoDeReservaWeb(r.id);
  if (!cobro) return null;
  // La matrícula se paga con el mismo cobro, en un recibo aparte y sin suscripción: ese no dice qué clase compró.
  const { data: recibos, error: errRecibo } = await admin.from('recibos').select('estado, suscripcion_id, stripe_payment_intent_id')
    .eq('studio_id', r.studio_id).eq('stripe_payment_intent_id', cobro).not('suscripcion_id', 'is', null)
    .order('id', { ascending: true }).limit(1);
  if (errRecibo) throw new Error(`leyendo el recibo del pago: ${errRecibo.message}`);
  const recibo = recibos?.[0] as { estado: string; suscripcion_id: string; stripe_payment_intent_id: string } | undefined;

  const { data: sus, error } = await admin
    .from('suscripciones')
    .select('estado, sesiones_restantes, fecha_fin, planes_tarifa(tipo)')
    // Por estudio Y por socia: el email lleva su saldo y su caducidad, y no puede ser el de otra persona.
    .eq('id', recibo?.suscripcion_id ?? suscripcionDeReservaWeb(r.id)!).eq('studio_id', r.studio_id).eq('socio_id', r.socio_id)
    .maybeSingle();
  if (error) throw new Error(`leyendo lo que compró: ${error.message}`);
  const plan = sus?.planes_tarifa as { tipo?: string } | { tipo?: string }[] | null | undefined;
  return {
    ...decidirCierreDeEspera({
      tipoPlan: (Array.isArray(plan) ? plan[0]?.tipo : plan?.tipo) ?? null,
      sesionesRestantes: (sus?.sesiones_restantes as number | null) ?? null,
      // Devolver el dinero no siempre quita la clase del saldo: con el recibo devuelto ya no hay nada que resolver ni que
      // contarle. Una devolución parcial deja el recibo cobrado, y la clase sigue siendo suya.
      estadoSuscripcion: recibo?.estado === 'DEVUELTO' ? null : (sus?.estado as string | null) ?? null,
    }),
    paymentIntentId: recibo?.stripe_payment_intent_id ?? null,
    fechaFin: (sus?.fecha_fin as string | null) ?? null,
  };
}
