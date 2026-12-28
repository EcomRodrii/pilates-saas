// ¿Qué pasó con el pago que este recibo ya tenía? SOLO LEE: ni crea, ni cancela, ni suelta nada. Se pregunta antes de
// decirle a nadie que compre o venda otro bono; todo lo dudoso es «incierto», porque equivocarse son dos pagos.
import type { SupabaseClient } from '@supabase/supabase-js';
import { preparadorDeStripe } from '@/lib/cobros/antes-de-cobrar-a-mano-servidor';
import { proveedorDeReferencia } from '@/lib/pos/sumup';
import { vidaDelCobroDeLaCajaEnElRecibo } from '@/lib/pos/cobro-del-estudio';

export type PagoPrevio = 'ninguno' | 'fallido' | 'pagado' | 'pendiente' | 'incierto';

export interface ReferenciasDePago {
  checkout_session_id?: unknown; stripe_payment_intent_id?: unknown; cobro_mostrador_pi?: unknown;
  cobro_mostrador_checkout_session_id?: unknown; cobro_off_session_clave?: unknown;
}

export async function pagoPrevioDelRecibo(
  admin: SupabaseClient, studioId: string, reciboId: string, recibo: ReferenciasDePago, origen: string,
): Promise<PagoPrevio> {
  if (recibo.cobro_off_session_clave) return 'pendiente';
  const refs = [...new Set([recibo.checkout_session_id, recibo.stripe_payment_intent_id, recibo.cobro_mostrador_pi,
    recibo.cobro_mostrador_checkout_session_id].filter((r): r is string => typeof r === 'string' && r !== ''))];
  if (refs.length === 0) return 'ninguno';
  const stripe = preparadorDeStripe(admin, studioId);
  const estados = await Promise.all(refs.map(async (ref): Promise<PagoPrevio> => {
    try {
      if (proveedorDeReferencia(ref) === 'sumup') {
        const vida = await vidaDelCobroDeLaCajaEnElRecibo(admin, studioId, reciboId, ref, { origen });
        return vida === 'pagado' ? 'pagado' : vida === 'vivo' ? 'pendiente' : vida === 'muerto' ? 'fallido' : 'incierto';
      }
      const s = await stripe();
      if (s.tipo !== 'listo') return 'incierto';
      const opc = { stripeAccount: s.cuenta };
      if (ref.startsWith('cs_')) {
        const cs = await s.stripe.checkout.sessions.retrieve(ref, undefined, opc);
        if (cs.status === 'expired') return 'fallido';
        return cs.status === 'complete' && cs.payment_status === 'paid' ? 'pagado' : 'pendiente';
      }
      if (!ref.startsWith('pi_')) return 'incierto';
      const pi = await s.stripe.paymentIntents.retrieve(ref, {}, opc);
      if (pi.status === 'canceled') return 'fallido';
      // Un `requires_*` todavía puede cobrarse.
      return pi.status === 'succeeded' || pi.status === 'requires_capture' ? 'pagado' : 'pendiente';
    } catch {
      return 'incierto';
    }
  }));
  return (['pagado', 'incierto', 'pendiente'] as const).find((e) => estados.includes(e)) ?? 'fallido';
}
