import type { SupabaseClient } from '@supabase/supabase-js';
import { claveWebhook, fallarWebhookEvent, marcarWebhookProcesado, reclamarWebhookEvent } from '../../webhook-idempotencia.ts';

/**
 * El aviso de respaldo (cuando el libro no pudo abrir el incidente) UNA vez por factura y motivo,
 * no una por cada intento de cobro. Si el correo no sale, se suelta la reclamación para que lo
 * reintente el siguiente evento. Si la base no contesta al reclamar, se envía: antes repetido que
 * perdido. ponytail: usa `webhook_events` (purga a los 30 días, más que el ciclo de reintentos).
 */
export async function avisarRespaldoUnaVez(
  admin: SupabaseClient, facturaId: string, motivo: string, enviar: () => Promise<{ ok: boolean }>,
): Promise<void> {
  const clave = claveWebhook('billing', `aviso-fallo:${facturaId}:${motivo}`);
  if (!await reclamarWebhookEvent(admin, clave, 'aviso-fallo-saas')) return;
  let ok = false;
  try {
    ok = (await enviar()).ok;
  } finally {
    await (ok ? marcarWebhookProcesado(admin, clave) : fallarWebhookEvent(admin, clave));
  }
}
