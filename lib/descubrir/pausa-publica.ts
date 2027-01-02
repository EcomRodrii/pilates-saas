import 'server-only';
import { cache } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

// Solo descubrimiento: ante una lectura incierta no se anuncian estudios. La regla de pausa
// y sus consumidoras de reservas/acceso conservan su propio tratamiento de errores.
export const pausadosParaDescubrir = cache(async (
  admin: Pick<SupabaseClient, 'rpc'>, studioId?: string,
): Promise<ReadonlySet<string>> => {
  const { data, error, count } = await admin.rpc('estudios_en_pausa', studioId ? { p_studio_id: studioId } : {}, { count: 'exact' });
  if (error || !Array.isArray(data)) throw new Error('No se ha podido verificar la pausa de los estudios');
  // No dar por completa una respuesta recortada por max_rows de PostgREST.
  if (!Number.isInteger(count) || count !== data.length) throw new Error('La lectura de pausa de los estudios está incompleta');
  const ids = new Set<string>();
  for (const fila of data as unknown[]) {
    if (!fila || typeof fila !== 'object' || !('studio_id' in fila) || typeof fila.studio_id !== 'string'
      || !('en_pausa' in fila) || typeof fila.en_pausa !== 'boolean') {
      throw new Error('La lectura de pausa de los estudios no es válida');
    }
    if (fila.en_pausa) ids.add(fila.studio_id);
  }
  return ids;
});

/** Excluir ANTES del límite del buscador; una tanda, no una RPC por resultado. */
export function sinPausados<Q>(consulta: Q, ids: ReadonlySet<string>): Q {
  if (ids.size === 0) return consulta;
  // Son IDs de texto: PostgREST exige comillas y escapar barra/comillas en los valores reservados.
  const literales = [...ids].map((id) => `"${id.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`);
  const q = consulta as unknown as { not(col: string, op: string, valor: string): Q };
  return q.not('id', 'in', `(${literales.join(',')})`);
}
