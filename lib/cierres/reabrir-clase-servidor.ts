import type { SupabaseClient } from '@supabase/supabase-js';
import { estadoReapertura, TEXTO_REAPERTURA, type EstadoReapertura } from './reabrir-clase.ts';
import { diaEnEstudio } from '../calendario-hora-estudio.ts';

const VIVAS = ['CONFIRMADA', 'LISTA_ESPERA', 'PENDIENTE_APROBACION'];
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

  // Los cierres antiguos no marcaban sus reservas (CANCELADA sin motivo). Con la clase cerrada el barrido semanal no
  // las compensa; al abrirla parecerían canceladas a tiempo por la alumna. Quedan como «no se sabe» (NULL), que tampoco
  // se compensa. Va ANTES de abrir la clase. No cambia su estado ni devuelve nada.
  const duda = await admin.from('reservas').update({ cancelada_tardia: null })
    .eq('studio_id', studioId).eq('sesion_id', sesionId).eq('estado', 'CANCELADA')
    .is('cancelada_motivo', null).eq('cancelada_tardia', false);
  if (duda.error) return { ok: false, status: 500, error: 'No se ha podido reabrir la clase.' };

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
  if (error) return { ok: false, status: 500, error: 'No se ha podido reabrir la clase.' };
  if (!data?.length) return { ok: false, status: 409, error: 'La clase ha cambiado mientras la reabrías. Recarga y vuelve a mirar.' };

  // Si alguien ha vuelto a cerrar ese día entre la comprobación y la escritura, se deshace.
  const otra = await admin.from('cierres_estudio').select('id')
    .eq('studio_id', studioId).lte('desde', c.dia).gte('hasta', c.dia).limit(1);
  if (!otra.error && otra.data?.length) {
    await admin.from('sesiones').update({ cancelada: true, cancelada_motivo: 'cierre_centro' })
      .eq('id', sesionId).eq('studio_id', studioId).eq('cancelada', false);
    return { ok: false, status: 409, error: TEXTO_REAPERTURA.sigue_cerrado };
  }
  return { ok: true };
}
