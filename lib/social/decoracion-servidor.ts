import type { SupabaseClient } from '@supabase/supabase-js';
import { marcoDe } from '@/lib/student/reto';
import { COLORES, TITULOS } from '@/lib/student/nivel';

export interface Decoracion { color: string | null; marco: string | null; titulo: string | null }

/**
 * Lo que llevan puesto, por `socioId`, SOLO de quien ha activado que se vea. Sin nivel ni cifras. Lo desbloqueado
 * se valida al equiparlo. Es adorno: si falla, la lista sale sin él.
 */
export async function decoracionDe(admin: SupabaseClient, studioId: string, socioIds: string[]): Promise<Map<string, Decoracion>> {
  const salida = new Map<string, Decoracion>();
  if (socioIds.length === 0) return salida;
  try {
    const fichas = await admin.from('socios').select('id, auth_user_id').eq('studio_id', studioId).in('id', socioIds);
    const filas = ((fichas.data ?? []) as { id: string; auth_user_id: string | null }[]).filter((f) => f.auth_user_id);
    if (filas.length === 0) return salida;
    const { data } = await admin.from('perfil_global').select('auth_user_id, color, marco, titulo')
      .in('auth_user_id', filas.map((f) => f.auth_user_id)).eq('visible_estudios', true);
    const porCuenta = new Map(((data ?? []) as { auth_user_id: string; color: string | null; marco: string | null; titulo: string | null }[]).map((p) => [p.auth_user_id, p]));
    for (const f of filas) {
      const p = porCuenta.get(f.auth_user_id!);
      if (!p) continue;
      salida.set(f.id, {
        color: COLORES.find((c) => c.id === p.color)?.valor ?? null,
        marco: marcoDe(p.marco)?.valor ?? null,
        titulo: TITULOS.find((c) => c.id === p.titulo)?.valor ?? null,
      });
    }
  } catch { /* sin adorno */ }
  return salida;
}
