import type { SupabaseClient } from '@supabase/supabase-js';
import { estadoReapertura, TEXTO_REAPERTURA, type EstadoReapertura } from './reabrir-clase.ts';
import { diaEnEstudio } from '../calendario-hora-estudio.ts';

const VIVAS = ['CONFIRMADA', 'LISTA_ESPERA', 'PENDIENTE_APROBACION'];
const NO_REABIERTA = 'No se ha podido reabrir la clase.';
const NO_LEIDA = 'No se ha podido comprobar la clase. Inténtalo de nuevo.';

type Fallo = { ok: false; status: number; error: string };

/** Qué pasaría al reabrirla. El estudio sale de la sesión de staff: de otro estudio responde como si no existiera. */
export async function consultarReapertura(
  admin: SupabaseClient, studioId: string, sesionId: string, ahoraMs: number = Date.now(),
): Promise<{ ok: true; estado: EstadoReapertura; dia: string } | Fallo> {
  const { data, error } = await admin.from('sesiones').select('inicio, cancelada, cancelada_motivo')
    .eq('id', sesionId).eq('studio_id', studioId).maybeSingle();
  if (error) return { ok: false, status: 503, error: NO_LEIDA };
  if (!data) return { ok: false, status: 404, error: 'Esa clase ya no existe.' };
  const dia = diaEnEstudio(data.inicio as string);
  const cierres = await admin.from('cierres_estudio').select('id')
    .eq('studio_id', studioId).lte('desde', dia).gte('hasta', dia).limit(1);
  const vivas = await admin.from('reservas').select('id')
    .eq('studio_id', studioId).eq('sesion_id', sesionId).in('estado', VIVAS).limit(1);
  if (cierres.error || vivas.error) return { ok: false, status: 503, error: NO_LEIDA };
  const estado = estadoReapertura({
    cancelada: data.cancelada === true,
    motivo: (data.cancelada_motivo as string | null) ?? null,
    inicioMs: Date.parse(data.inicio as string),
    diaCerrado: !!cierres.data?.length,
    reservasVivas: vivas.data?.length ?? 0,
  }, ahoraMs);
  return { ok: true, estado, dia };
}

/** La cancelación de cierre de siempre (`cancelarSesionPorMinimoNoAlcanzado`): marca, avisa, cancela y devuelve. */
export type CancelarPorCierre = (p: { studioId: string; sesionId: string; motivo: 'cierre_centro' }) => Promise<{ ok: true } | { error: string }>;

export async function reabrirClase(
  admin: SupabaseClient, studioId: string, sesionId: string, cancelarPorCierre: CancelarPorCierre, ahoraMs: number = Date.now(),
): Promise<{ ok: true } | Fallo> {
  const c = await consultarReapertura(admin, studioId, sesionId, ahoraMs);
  if (!c.ok) return c;
  if (c.estado !== 'se_puede') return { ok: false, status: 409, error: TEXTO_REAPERTURA[c.estado] };

  // Antes de abrir: si algo falla, sigue cerrada y se puede repetir. Las reservas canceladas NO se tocan: son historia.
  if (!await retirarAvisos(admin, studioId, sesionId)) return { ok: false, status: 500, error: NO_REABIERTA };
  const cita = await citaEnEseHueco(admin, studioId, sesionId);
  if (cita === null) return { ok: false, status: 503, error: NO_LEIDA };
  if (cita) return { ok: false, status: 409, error: 'Quien da la clase tiene una cita a esa hora. Muévela o cancélala antes de reabrir.' };

  // Compare-and-set: solo si sigue cancelada POR CIERRE y sin empezar.
  const { data, error } = await admin.from('sesiones')
    .update({ cancelada: false, cancelada_motivo: null })
    .eq('id', sesionId).eq('studio_id', studioId)
    .eq('cancelada', true).eq('cancelada_motivo', 'cierre_centro')
    .gt('inicio', new Date(ahoraMs).toISOString())
    .select('id');
  // 23P01: las restricciones de solape de sala e instructora.
  if (error?.code === '23P01') {
    return { ok: false, status: 409, error: 'Ya hay otra clase a esa hora en la misma sala o con la misma persona. Revisa el horario antes de reabrir esta.' };
  }
  if (error) return { ok: false, status: 500, error: NO_REABIERTA };
  if (!data?.length) return { ok: false, status: 409, error: 'La clase ha cambiado mientras la reabrías. Recarga y vuelve a mirar.' };

  // Alguien puede haber vuelto a poner el cierre mientras tanto. Declararlo guarda la fila y DESPUÉS lee las clases
  // abiertas: si la fila es posterior a esta lectura, él ve la clase y la cancela; si es anterior, se cancela aquí.
  // Sin poder leerlo, también: nunca queda abierta en un día que puede estar cerrado.
  const otra = await admin.from('cierres_estudio').select('id')
    .eq('studio_id', studioId).lte('desde', c.dia).gte('hasta', c.dia).limit(1);
  if (!otra.error && !otra.data?.length) return { ok: true };

  const r = await cancelarPorCierre({ studioId, sesionId, motivo: 'cierre_centro' }).catch(() => ({ error: 'fallo' }));
  // La función compartida no mira si su marca se ha escrito: se comprueba aquí.
  const quedo = await admin.from('sesiones').select('cancelada').eq('id', sesionId).eq('studio_id', studioId).maybeSingle();
  if ('error' in r || quedo.error || quedo.data?.cancelada !== true) return { ok: false, status: 500, error: 'Se ha vuelto a cerrar ese día y la clase no ha quedado bien cancelada. Cancélala desde el calendario y revisa sus reservas.' };
  return { ok: false, status: 409, error: otra.error
    ? 'No se ha podido confirmar que ese día siga abierto, así que la clase se ha vuelto a cancelar.'
    : TEXTO_REAPERTURA.sigue_cerrado };
}

/** Retira las claves de aviso de la cancelación anterior: si se vuelve a cancelar, se vuelve a avisar. */
async function retirarAvisos(admin: SupabaseClient, studioId: string, sesionId: string): Promise<boolean> {
  const avisos = await admin.from('notification').select('id, dedup_key')
    .eq('studio_id', studioId).like('dedup_key', `clase-cancelada:${sesionId}:%`);
  if (avisos.error) return false;
  for (const a of (avisos.data ?? []) as { id: string; dedup_key: string }[]) {
    const r = await admin.from('notification').update({ dedup_key: `reabierta:${a.id}:${a.dedup_key}` })
      .eq('id', a.id).eq('studio_id', studioId);
    if (r.error) return false;
  }
  return true;
}

/** ¿Tiene quien la da una cita 1:1 en ese hueco? Con la clase cancelada se podía reservar. null = no se sabe. */
async function citaEnEseHueco(admin: SupabaseClient, studioId: string, sesionId: string): Promise<boolean | null> {
  const s = await admin.from('sesiones').select('inicio, fin, instructor_id')
    .eq('id', sesionId).eq('studio_id', studioId).maybeSingle();
  if (s.error) return null;
  if (!s.data?.instructor_id) return false;
  const citas = await admin.from('citas').select('id')
    .eq('studio_id', studioId).eq('instructor_id', s.data.instructor_id as string)
    .in('estado', ['PENDIENTE', 'CONFIRMADA']).lt('inicio', s.data.fin as string).gt('fin', s.data.inicio as string).limit(1);
  return citas.error ? null : !!citas.data?.length;
}
