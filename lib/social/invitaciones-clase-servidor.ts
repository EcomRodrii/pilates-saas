import type { SupabaseClient } from '@supabase/supabase-js';
import { claveApuntada, invitacionesVisibles, type FilaInvitacion, type Invitacion } from './invitaciones-clase.ts';
import { emitirAmigaResponde } from '@/lib/notifications/emit';
import { amigasActivas } from '@/lib/social/amigas-servidor';

const COLUMNAS = 'id, sesion_id, de_socio_id, para_socio_id, declinada_en';

/** Quién deja que sus amigas vean a qué clases va. */
async function quienesComparten(admin: SupabaseClient, studioId: string, ids: string[]): Promise<Set<string>> {
  const { data } = await admin.from('socios').select('id').eq('studio_id', studioId).in('id', ids).eq('amigas_ven_mis_clases', true);
  return new Set(((data ?? []) as { id: string }[]).map((s) => s.id));
}

/** Mis invitaciones con mis amigas. Un fallo aquí no tumba la pantalla de Amigas. */
export async function leerInvitaciones(
  admin: SupabaseClient, studioId: string, socioId: string, amigas: ReadonlyMap<string, string>,
): Promise<Invitacion[]> {
  if (amigas.size === 0) return [];
  const { data, error } = await admin.from('invitaciones_clase').select(COLUMNAS)
    .eq('studio_id', studioId).or(`de_socio_id.eq.${socioId},para_socio_id.eq.${socioId}`)
    .order('creado_en', { ascending: false }).limit(50);
  if (error) return [];
  const filas = (data ?? []) as FilaInvitacion[];
  if (filas.length === 0) return [];
  const comparten = await quienesComparten(admin, studioId, filas.map((f) => f.para_socio_id));
  const { data: reservas } = await admin.from('reservas').select('sesion_id, socio_id')
    .eq('studio_id', studioId).in('sesion_id', filas.map((f) => f.sesion_id))
    // La mía la veo siempre; la de otra, solo si comparte sus clases.
    .in('socio_id', filas.map((f) => f.para_socio_id).filter((id) => id === socioId || comparten.has(id)))
    .in('estado', ['CONFIRMADA', 'ASISTIDA']);
  const apuntadas = new Set(((reservas ?? []) as { sesion_id: string; socio_id: string }[]).map((r) => claveApuntada(r.sesion_id, r.socio_id)));
  return invitacionesVisibles(filas, socioId, amigas, apuntadas);
}

/** Tras reservar: quien la invitó se entera, si ella comparte sus clases y siguen siendo amigas. Nunca rompe la reserva. */
export async function avisarInvitantes(admin: SupabaseClient, studioId: string, sesionId: string, socioId: string): Promise<void> {
  try {
    if (!(await amigasActivas(admin, studioId, socioId)) || !(await quienesComparten(admin, studioId, [socioId])).has(socioId)) return;
    const { data } = await admin.from('invitaciones_clase').select(COLUMNAS)
      .eq('studio_id', studioId).eq('sesion_id', sesionId).eq('para_socio_id', socioId);
    for (const f of (data ?? []) as FilaInvitacion[]) {
      const { data: amistad } = await admin.from('socio_companeras').select('id').eq('studio_id', studioId).eq('estado', 'aceptada')
        .or(`and(solicitante_id.eq.${socioId},destinataria_id.eq.${f.de_socio_id}),and(solicitante_id.eq.${f.de_socio_id},destinataria_id.eq.${socioId})`)
        .limit(1).maybeSingle();
      if (amistad) await emitirAmigaResponde(admin, { studioId, deSocioId: socioId, paraSocioId: f.de_socio_id, sesionId, seApunta: true });
    }
  } catch (e) {
    console.error('[invitaciones] avisarInvitantes:', e instanceof Error ? e.message : e);
  }
}
