import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { devolucionPermitida, esColumnaInexistente } from '@/lib/reservas/consumo-bono-reserva';
import { reportDbError } from '@/lib/supabase-data';

// Al cancelar: reservas RASTREADAS cuyo cobro nunca salió de un bono (sin bono,
// o canceladas con el cobro aún en vuelo — ver `devolucionPermitida`). A esas no
// se les devuelve sesión: regalaría saldo. Hay que leerlo DESPUÉS de cancelar:
// un cobro que aún no hubiera terminado ya ve la reserva cancelada y no descuenta.
// Sin la migración aplicada (columnas inexistentes) devuelve vacío y todo sigue
// como siempre; un error de lectura también, pero se reporta.
export async function reservasSinCobroRegistrado(
  admin: SupabaseClient, studioId: string, reservaIds: string[],
): Promise<Set<string>> {
  const sinCobro = new Set<string>();
  if (reservaIds.length === 0) return sinCobro;
  const { data, error } = await admin.from('reservas')
    .select('id, bono_consumo_rastreado, bono_suscripcion_id')
    .eq('studio_id', studioId).in('id', reservaIds);
  if (error) {
    if (!esColumnaInexistente(error)) reportDbError('[reservasSinCobroRegistrado]', error);
    return sinCobro;
  }
  for (const r of data ?? []) {
    if (!devolucionPermitida(r)) sinCobro.add(r.id as string);
  }
  return sinCobro;
}

