// ─────────────────────────────────────────────────────────────────────────────
// Lo que deben HOY las clientas de un estudio, leído en el momento (servidor).
//
// Un recordatorio de deuda (COBRAR_PENDIENTE de Ingresos I3) se generó con el
// importe de aquel día. Antes de reclamar nada —el envío al aprobar
// (`ejecutarContactoSocia`) y el WhatsApp que abre la propietaria desde el
// Centro de Control (GET /api/decisiones)— se vuelve a mirar lo que debe ahora,
// SIEMPRE acotado al estudio de quien pregunta: con service-role no hay RLS que
// lo haga, y el `socio_id` de una recomendación no es de fiar por sí solo.
// ─────────────────────────────────────────────────────────────────────────────

import * as Sentry from '@sentry/nextjs';
import { requireSupabaseAdmin } from '@/lib/db/supabase-admin';
import { PREFIJO_RECIBO_PENALIZACION } from '@/lib/billing/penalizacion-aprobar-reglas';
import { deudaAlEnviar, type ReciboParaCobro } from './mensajes-socia.ts';

/**
 * Deuda vigente de cada clienta pedida (0 si ya no debe nada), o `null` si no
 * se ha podido leer: sin saberlo no se le reclama nada ni se escribe un importe.
 */
export async function deudasVigentesDeSocias(studioId: string, socioIds: readonly string[], ahora = new Date()): Promise<Map<string, number> | null> {
  const ids = [...new Set(socioIds)];
  if (ids.length === 0) return new Map();
  const { data, error } = await requireSupabaseAdmin().from('recibos')
    .select('id, socio_id, estado, importe, fecha_vencimiento')
    .eq('studio_id', studioId).eq('estado', 'PENDIENTE').in('socio_id', ids);
  if (error) { Sentry.captureException(error, { tags: { fn: 'deudasVigentesDeSocias' } }); return null; }
  return deudasPorSocia(ids, data ?? [], ahora);
}

/** Una fila de `recibos` tal como la lee `deudasVigentesDeSocias`. */
export interface FilaReciboDeuda { id: string; socio_id: string | null; estado: string; importe: number | string; fecha_vencimiento: string }

/**
 * Agrupa por clienta (lógica pura, ver cobros-mensaje-por-caso.test.ts): cada
 * clienta pedida tiene su cifra, 0 si no le queda nada; un recibo de otra
 * clienta que no se pidió no cuenta para nadie.
 */
export function deudasPorSocia(ids: readonly string[], filas: readonly FilaReciboDeuda[], ahora: Date): Map<string, number> {
  const porSocia = new Map<string, ReciboParaCobro[]>(ids.map(id => [id, []]));
  for (const x of filas) {
    if (!x.socio_id) continue;
    porSocia.get(x.socio_id)?.push({ id: x.id, estado: x.estado, importe: Number(x.importe), fechaVencimiento: x.fecha_vencimiento });
  }
  return new Map([...porSocia].map(([id, recibos]) => [id, deudaAlEnviar(recibos, ahora, PREFIJO_RECIBO_PENALIZACION)]));
}
