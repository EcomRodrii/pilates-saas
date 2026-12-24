// Lo que el repaso diario (72 h) encuentra pagado y sin entregar fuera de las 12 h del conciliador. Sin recibo que lo
// recuerde, el aviso es su rastro en el panel: uno por pago, con la misma clave que el del conciliador. Solo lee y
// avisa; no entrega ni devuelve nada.
//
// Antes de decir «no se ha entregado» se mira la fila que lo demostraría. Si no se puede leer, se calla y mañana se
// repite: un aviso falso puede acabar en una devolución de algo que sí se entregó.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Pendiente } from './conciliar-sesiones.ts';
import { avisarCobroSinEntregar, idsDe, type DependenciasEntrega } from './entregar-plan-comprado.ts';

async function avisar(admin: SupabaseClient, p: Parameters<NonNullable<DependenciasEntrega['avisarSinEntregar']>>[1], deps: DependenciasEntrega) {
  const emitir = deps.avisarSinEntregar ?? (await import('../notifications/emit.ts')).emitirPagoSinEntregar;
  await emitir(admin, p);
}

export async function avisarCobroEscapado(
  admin: SupabaseClient, p: Pendiente, centimos: number | null, deps: DependenciasEntrega = {},
  /** El cargo de la sesión: es la clave con la que avisa la confirmación de un recibo anulado. */
  paymentIntentId: string | null = null,
): Promise<void> {
  try {
    const reciboId = p.tipo === 'plan' ? idsDe(p.sesionId).reciboId : p.reciboId;
    const { data, error } = await admin.from('recibos').select('estado, concepto').eq('id', reciboId).eq('studio_id', p.studioId).maybeSingle();
    if (error) return;
    if (p.tipo === 'plan') {
      // Con su recibo, ya se entregó (o quedó «para revisar»).
      if (!data) await avisarCobroSinEntregar(admin, { studioId: p.studioId, planId: p.planId, sessionId: p.sesionId, importeCobradoCentimos: centimos }, { ok: false, motivo: 'error' }, deps);
      return;
    }
    if (data?.estado === 'DEVUELTO' || data?.estado === 'COBRADO') return;
    await avisar(admin, {
      studioId: p.studioId, pago: paymentIntentId ?? p.sesionId, importe: centimos != null ? centimos / 100 : null,
      concepto: (data?.concepto as string | undefined) ?? 'un cobro online', reciboId: data ? p.reciboId : null,
    }, deps);
  } catch (e) {
    console.error('[avisarCobroEscapado]', e instanceof Error ? e.message : e);
  }
}

/** Tarjetas regalo pagadas cuya tarjeta no existe: no llevan plan ni recibo, así que no salen entre los pendientes. */
export async function avisarRegalosEscapados(
  admin: SupabaseClient, studioId: string,
  sesiones: { id: string; created: number; status: string | null; payment_status: string; amount_total: number | null; metadata: Record<string, string> | null }[],
  creadasAntesDeS: number, deps: DependenciasEntrega = {},
): Promise<void> {
  for (const s of sesiones) {
    if (s.metadata?.origen !== 'regalo' || s.status !== 'complete' || s.payment_status !== 'paid' || s.created >= creadasAntesDeS) continue;
    try {
      const { data, error } = await admin.from('tarjetas_regalo').select('id').eq('studio_id', studioId).eq('checkout_session_id', s.id).maybeSingle();
      if (error || data) continue;
      await avisar(admin, { studioId, pago: s.id, importe: s.amount_total != null ? s.amount_total / 100 : null, concepto: 'una tarjeta regalo' }, deps);
    } catch (e) {
      console.error('[avisarRegalosEscapados]', e instanceof Error ? e.message : e);
    }
  }
}
