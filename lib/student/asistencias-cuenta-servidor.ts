import type { SupabaseClient } from '@supabase/supabase-js';
import { hoyEnEstudio } from '@/lib/utils';

/**
 * El día de cada clase asistida de una CUENTA, una por sesión, en todos sus estudios. Solo para devolvérselo a ella.
 * `desde` (ISO) acota; sin él, toda la historia.
 */
export async function diasAsistidos(admin: SupabaseClient, userId: string, desde?: string): Promise<string[]> {
  const fichas = await admin.from('socios').select('id').eq('auth_user_id', userId).is('borrado_en', null);
  if (fichas.error) throw fichas.error;
  const ids = ((fichas.data ?? []) as { id: string }[]).map((f) => f.id);
  if (ids.length === 0) return [];
  // Margen de un día antes: el corte fino se hace con el día local.
  const corte = desde ? new Date(Date.parse(`${desde}T00:00:00Z`) - 86_400_000).toISOString() : null;
  const porSesion = new Map<string, string>();
  for (let de = 0; ; de += 500) {
    let consulta = admin.from('reservas').select('id, sesion_id, sesiones!inner(inicio)')
      .in('socio_id', ids).eq('estado', 'ASISTIDA');
    if (corte) consulta = consulta.gte('sesiones.inicio', corte);
    const { data, error } = await consulta.order('id').range(de, de + 499);
    if (error) throw error;
    const filas = (data ?? []) as unknown as { sesion_id: string; sesiones: { inicio: string } }[];
    for (const r of filas) porSesion.set(r.sesion_id, hoyEnEstudio(new Date(r.sesiones.inicio)));
    if (filas.length < 500) break;
  }
  return [...porSesion.values()];
}
