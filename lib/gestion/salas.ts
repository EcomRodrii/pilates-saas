// Las salas desde Tentare Manager: cambiar el nombre y las plazas. Se escribe con la sesión de quien lo hace, así que
// manda la RLS (`salas_update`: su sede y `puede_gestionar_sede()`). Las clases ya creadas NO se tocan.
// Sin alias `@/`: lo prueba `node --test`.
import type { SupabaseClient } from '@supabase/supabase-js';
import { salaCambiosToDb } from '../sala-cambios.ts';

export interface SalaManager { id: string; nombre: string; capacidad: number }
export const SIN_PERMISO_SALAS = 'No tienes permiso para cambiar las salas. Pídeselo al propietario o a la responsable de sede.';

export async function leerSalas(db: SupabaseClient, studioId: string): Promise<SalaManager[]> {
  const { data, error } = await db.from('salas').select('id, nombre, capacidad').eq('studio_id', studioId).order('nombre', { ascending: true });
  if (error) throw error;
  return (data ?? []) as SalaManager[];
}

/** Cuántas clases por venir de esa sala tienen más plazas que la capacidad nueva. */
export async function clasesPorEncima(db: SupabaseClient, studioId: string, salaId: string, capacidad: number, ahora = new Date()): Promise<number> {
  const { count, error } = await db.from('sesiones').select('id', { count: 'exact', head: true })
    .eq('studio_id', studioId).eq('sala_id', salaId).eq('cancelada', false).gt('inicio', ahora.toISOString()).gt('aforo_maximo', capacidad);
  if (error) throw error;
  return count ?? 0;
}

export function textoClasesPorEncima(n: number, capacidad: number): string {
  const una = n === 1;
  return `${una ? '1 clase que viene tiene' : `${n} clases que vienen tienen`} más de ${capacidad} plazas. No se ${una ? 'cambia' : 'cambian'} ni se cancela ninguna reserva: ${una ? 'seguirá' : 'seguirán'} admitiendo las mismas. Ajusta el aforo desde cada clase.`;
}

export async function guardarSala(
  db: SupabaseClient, studioId: string, salaId: string, cambios: Partial<Pick<SalaManager, 'nombre' | 'capacidad'>>,
): Promise<{ ok: true } | { ok: false; error: unknown }> {
  // Se piden las filas de vuelta: sin permiso, la RLS no da error, solo no toca ninguna.
  const { data, error } = await db.from('salas').update(salaCambiosToDb(cambios)).eq('id', salaId).eq('studio_id', studioId).select('id');
  if (error) return { ok: false, error };
  return data?.length ? { ok: true } : { ok: false, error: new Error(SIN_PERMISO_SALAS) };
}
