// Las copias de un estudio que se purga. Van ANTES que sus filas: sin fila no hay desde dónde volver a encontrarlas.
import type { SupabaseClient } from '@supabase/supabase-js';
import { borrarPrefijoR2, r2Configurado } from '../r2.ts';

/**
 * Devuelve si había R2 que vaciar. LANZA si no consta que no quede nada (no se puede listar o borrar en algún bucket,
 * o hay copias en R2 y aquí no está configurado): quien llama no puede borrar filas ni dar la purga por completa.
 */
export async function borrarCopiasDelEstudio(admin: SupabaseClient, studioId: string): Promise<boolean> {
  if (r2Configurado()) {
    await borrarPrefijoR2(`backups/${studioId}/`);
    return true;
  }
  const { data, error } = await admin.from('backups').select('id').eq('studio_id', studioId).not('storage_key', 'is', null).limit(1);
  if (error || !data) throw new Error('No se pudo comprobar si hay copias en R2');
  if (data.length > 0) throw new Error('Hay copias en R2 y R2 no está configurado');
  return false;
}
