import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cuentaComoServicio, mesFacturacion, type EstadoMensajeMeta } from './contador.ts';

const TABLA = 'whatsapp_servicio_entregados';

/** Anota un entregado. Repetido (mismo id de mensaje) no suma. */
export async function anotarEntregado(
  admin: SupabaseClient, studioId: string, numeroId: string, status: EstadoMensajeMeta & { id?: string },
): Promise<void> {
  if (!status.id || !cuentaComoServicio(status)) return;
  const ts = Number(status.timestamp);
  const fecha = Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000) : new Date();
  const { error } = await admin.from(TABLA).upsert(
    { studio_id: studioId, wamid: status.id, numero_id: numeroId, mes: mesFacturacion(fecha) },
    { onConflict: 'studio_id,wamid', ignoreDuplicates: true },
  );
  if (error) throw new Error(`whatsapp: contador: ${error.message}`);
}

/** Los entregados de este mes de ese número. Lanza si no se puede leer: «no lo sé» no es «cero». */
export async function entregadosDelMes(admin: SupabaseClient, studioId: string, numeroId: string, ahora = new Date()): Promise<number> {
  const { count, error } = await admin.from(TABLA).select('wamid', { count: 'exact', head: true })
    .eq('studio_id', studioId).eq('numero_id', numeroId).eq('mes', mesFacturacion(ahora));
  if (error || count == null) throw new Error(`whatsapp: contador: ${error?.message ?? 'sin recuento'}`);
  return count;
}
