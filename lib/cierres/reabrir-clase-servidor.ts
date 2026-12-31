import type { SupabaseClient } from '@supabase/supabase-js';
import { estadoReapertura, TEXTO_REAPERTURA, type EstadoReapertura } from './reabrir-clase.ts';
import { diaEnEstudio } from '../calendario-hora-estudio.ts';

const VIVAS = ['CONFIRMADA', 'LISTA_ESPERA', 'PENDIENTE_APROBACION'];
const NUNCA_TUVO_PLAZA = ['LISTA_ESPERA', 'PENDIENTE_APROBACION'];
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

export async function reabrirClase(
  admin: SupabaseClient, studioId: string, sesionId: string, ahoraMs: number = Date.now(),
): Promise<{ ok: true } | Fallo> {
  const c = await consultarReapertura(admin, studioId, sesionId, ahoraMs);
  if (!c.ok) return c;
  if (c.estado !== 'se_puede') return { ok: false, status: 409, error: TEXTO_REAPERTURA[c.estado] };

  // Todo lo que sigue va ANTES de abrir la clase: si algo falla, sigue cerrada y se puede repetir.
  const antes = await prepararReservas(admin, studioId, sesionId);
  if (!antes) return { ok: false, status: 500, error: NO_REABIERTA };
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

  // Si alguien ha vuelto a cerrar ese día entre la comprobación y la escritura, se deshace; salvo que ya haya
  // alguien apuntado, que dejaría una cancelación a medias.
  const otra = await admin.from('cierres_estudio').select('id')
    .eq('studio_id', studioId).lte('desde', c.dia).gte('hasta', c.dia).limit(1);
  if (!otra.error && otra.data?.length) {
    const vivas = await admin.from('reservas').select('id')
      .eq('studio_id', studioId).eq('sesion_id', sesionId).in('estado', VIVAS).limit(1);
    if (!vivas.error && !vivas.data?.length) {
      const vuelta = await admin.from('sesiones').update({ cancelada: true, cancelada_motivo: 'cierre_centro' })
        .eq('id', sesionId).eq('studio_id', studioId).eq('cancelada', false);
      if (!vuelta.error) return { ok: false, status: 409, error: TEXTO_REAPERTURA.sigue_cerrado };
    }
  }
  return { ok: true };
}

/**
 * Deja las reservas y avisos de la clase listos para volver a abrirla. Ninguna cambia de estado ni se devuelve nada.
 *  · Lo que quitó el cierre (marcado) y la cola que nunca tuvo plaza dejan de contar como «cancelaste tarde»: con la
 *    clase cancelada lo tapaba `sesiones.cancelada`.
 *  · Los cierres antiguos no marcaban: su «a tiempo» queda en «no se sabe», que el barrido semanal no compensa.
 *  · Las claves de aviso de la cancelación anterior se retiran: si se vuelve a cancelar, se vuelve a avisar.
 */
async function prepararReservas(admin: SupabaseClient, studioId: string, sesionId: string): Promise<boolean> {
  const canceladas = () => admin.from('reservas').update({ cancelada_tardia: null })
    .eq('studio_id', studioId).eq('sesion_id', sesionId).eq('estado', 'CANCELADA');
  const delCierre = await canceladas().eq('cancelada_motivo', 'cierre_centro');
  const antiguas = await canceladas().is('cancelada_motivo', null).eq('cancelada_tardia', false);
  if (delCierre.error || antiguas.error) return false;

  const historial = await admin.from('reservas_eventos').select('reserva_id, antes, despues')
    .eq('studio_id', studioId).eq('sesion_id', sesionId);
  if (historial.error) return false;
  const cola = ((historial.data ?? []) as { reserva_id: string; antes: { estado?: string } | null; despues: { estado?: string } | null }[])
    .filter(e => e.despues?.estado === 'CANCELADA' && NUNCA_TUVO_PLAZA.includes(e.antes?.estado ?? ''))
    .map(e => e.reserva_id);
  if (cola.length && (await canceladas().in('id', cola)).error) return false;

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
