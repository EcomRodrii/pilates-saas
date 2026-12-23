// Tras un cobro, una venta, una asignación o una reactivación: volver a recorrer las colas donde esta persona espera.
// `promocionar_siguiente_espera` salta a quien no tiene derecho ese día y, sin esto, nada volvía a mirar la cola.
// No decide nada: la base sigue mandando en aforo, derecho y ORDEN (puede subir alguien que iba delante).
import type { SupabaseClient } from '@supabase/supabase-js';

export type PromoverSesion = (admin: SupabaseClient, p: { studioId: string; sesionId: string }) => Promise<boolean>;

/** Tope de clases por pasada: nadie espera en tantas. */
const MAX_SESIONES = 20;
/** Plazas seguidas de una misma clase, si quien sube va delante de esta persona. */
const MAX_POR_SESION = 3;

export async function reevaluarEsperaDeSocia(
  admin: SupabaseClient,
  p: { studioId: string; socioId: string },
  promover?: PromoverSesion,
): Promise<{ promovidas: number; fallos: number }> {
  const res = { promovidas: 0, fallos: 0 };
  const ahora = new Date().toISOString();
  const esperando = async (): Promise<string[]> => {
    const { data, error } = await admin.from('reservas')
      .select('sesion_id, sesiones!inner(inicio)')
      .eq('studio_id', p.studioId).eq('socio_id', p.socioId).eq('estado', 'LISTA_ESPERA')
      .is('oferta_expira_en', null).gt('sesiones.inicio', ahora).limit(MAX_SESIONES);
    if (error) throw new Error(error.message);
    return (data ?? []).map(r => (r as { sesion_id: string }).sesion_id);
  };
  // Una oferta viva no ocupa aforo: promover otra vez ofrecería la misma plaza a dos personas.
  const conOfertaViva = async (ids: string[]): Promise<Set<string>> => {
    const { data, error } = await admin.from('reservas').select('sesion_id')
      .eq('studio_id', p.studioId).eq('estado', 'LISTA_ESPERA').in('sesion_id', ids).gt('oferta_expira_en', ahora);
    if (error) throw new Error(error.message);
    return new Set((data ?? []).map(r => (r as { sesion_id: string }).sesion_id));
  };

  const ids = await esperando();
  if (ids.length === 0) return res;
  const subir = promover ?? (await import('@/lib/db/supabase-data-admin')).promocionarEsperaDeSesion;
  for (const sesionId of ids) {
    try {
      for (let i = 0; i < MAX_POR_SESION; i++) {
        if ((await conOfertaViva([sesionId])).size > 0) break;
        if (!(await subir(admin, { studioId: p.studioId, sesionId }))) break;
        res.promovidas += 1;
        if (!(await esperando()).includes(sesionId)) break;
      }
    } catch {
      res.fallos += 1;
    }
  }
  return res;
}
