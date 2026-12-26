import type { SupabaseClient } from '@supabase/supabase-js';
import type { DiaHorario } from '../types.ts';

/**
 * Horario semanal del estudio (`studio_horario`, migr 20260804210500). Un solo upsert de las 7 filas: todo o nada, no
 * autoguardado por fila. La RLS de escritura exige `puede_gestionar_sede()` (propietaria o gerencia); si el rol no cuadra,
 * Supabase devuelve cero filas sin error, así que se cuentan.
 */
export async function guardarHorarioEstudio(db: SupabaseClient, studioId: string, dias: readonly DiaHorario[]): Promise<{ ok: true } | { ok: false; error: unknown }> {
  const filas = dias.map(d => ({
    studio_id: studioId,
    dia_semana: d.diaSemana,
    abierto: d.abierto,
    hora_apertura: d.abierto ? d.horaApertura : null,
    hora_cierre: d.abierto ? d.horaCierre : null,
  }));
  const { data, error } = await db
    .from('studio_horario')
    .upsert(filas, { onConflict: 'studio_id,dia_semana' })
    .select('dia_semana');
  if (error) return { ok: false, error };
  if ((data?.length ?? 0) !== filas.length) return { ok: false, error: { message: 'No tienes permiso para editar el horario del estudio' } };
  return { ok: true };
}
