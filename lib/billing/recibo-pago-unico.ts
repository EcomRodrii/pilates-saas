// ¿Cobrar este recibo de renovación sería cobrar sin dar nada? Un bono de pago único no lo recarga la base.
// Misma regla que `renovar-plan` (`esDePagoUnico`); `null` = no se pudo comprobar y no se abre el pago.
import type { SupabaseClient } from '@supabase/supabase-js';
import { esDePagoUnico } from '@/lib/bolsas';

export async function renovacionDePagoUnico(
  admin: SupabaseClient, studioId: string, sus: { plan_id?: unknown; bolsas?: unknown } | null,
): Promise<boolean | null> {
  let tarifa: { tipo: string | null; reparto_sesiones: unknown } | null = null;
  if (sus?.plan_id) {
    const { data, error } = await admin.from('planes_tarifa')
      .select('tipo, reparto_sesiones').eq('id', sus.plan_id as string).eq('studio_id', studioId).maybeSingle();
    if (error) return null;
    tarifa = data;
  }
  return esDePagoUnico(sus?.bolsas, { tipo: tarifa?.tipo, reparto: tarifa?.reparto_sesiones });
}
