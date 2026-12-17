import type { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { uid } from '@/lib/utils';
import { puedeActualizarValoracion } from '@/lib/valoraciones/agregado';
import { marcarValorada, solicitudDeCombinacion } from '@/lib/valoraciones/solicitud';

// La escritura de una valoración, compartida por las DOS puertas: el deep link
// del email (`/api/public/valorar`, token firmado) y la app de la alumna
// (`/api/public/valorar-clase`, JWT). Una sola forma de insertar y de resolver
// el «ya había valorado»: si mañana cambia la tabla, cambia aquí.

type Admin = NonNullable<ReturnType<typeof getSupabaseAdmin>>;

export type ResultadoGuardar =
  | { ok: true; actualizada: boolean; yaValorada?: boolean }
  | { ok: false; status: 404 | 409 | 500; error: string; detalle?: unknown };

export async function guardarValoracion(admin: Admin, p: {
  studioId: string; sesionId: string; socioId: string; puntuacion: number; comentario: string | null;
}, opciones: { soloSiNueva?: boolean } = {}): Promise<ResultadoGuardar> {
  // La clase debe existir y ser de este estudio. La instructora valorada es quien
  // REALMENTE la dio (sesiones.instructor_id — puede ser una sustituta).
  const { data: ses } = await admin
    .from('sesiones').select('instructor_id, studio_id, tipo_clase_id')
    .eq('id', p.sesionId).eq('studio_id', p.studioId).maybeSingle();
  if (!ses) return { ok: false, status: 404, error: 'Clase no encontrada' };
  if (!ses.instructor_id) return { ok: false, status: 409, error: 'Esta clase no tiene instructora asignada' };

  // Una valoración por combinación (tipo de clase + profesional): si ya valoró OTRA clase de la misma
  // combinación, ésta no se guarda (en ningún canal). Reenviar la MISMA clase sigue siendo idempotente.
  const combinacion = { studioId: p.studioId, socioId: p.socioId, tipoClaseId: ses.tipo_clase_id ?? null, instructorId: ses.instructor_id };
  const previaCombinacion = await solicitudDeCombinacion(admin, combinacion);
  if (previaCombinacion?.estado === 'VALORADA' && previaCombinacion.sesionId !== p.sesionId) {
    // Cambiar la nota de una clase que YA había valorado (histórico con varias de la misma combinación) no es valorar otra.
    const { data: suya } = await admin.from('valoraciones').select('id').eq('socio_id', p.socioId).eq('sesion_id', p.sesionId).maybeSingle();
    if (!suya) return { ok: false, status: 409, error: 'Ya valoraste esta clase con este profesional. Solo se valora una vez cada combinación.' };
  }

  const valoracionId = `val-${uid()}`;
  const { error } = await admin.from('valoraciones').insert({
    id: valoracionId,
    studio_id: p.studioId,
    instructor_id: ses.instructor_id,
    sesion_id: p.sesionId,
    socio_id: p.socioId,
    puntuacion: p.puntuacion,
    comentario: p.comentario,
  });
  if (!error) {
    // La combinación pasa a VALORADA con esta valoración: el otro canal (app o correo) deja de pedirla. Si otra
    // clase de la misma combinación llegó a la vez, el UNIQUE decide y esta se retira.
    let esMia = true;
    try { esMia = await marcarValorada(admin, { ...combinacion, sesionId: p.sesionId, valoracionId }); } catch { /* la valoración ya está guardada: no se pierde */ }
    if (!esMia) {
      await admin.from('valoraciones').delete().eq('id', valoracionId);
      return { ok: false, status: 409, error: 'Ya valoraste esta clase con este profesional. Solo se valora una vez cada combinación.' };
    }
    return { ok: true, actualizada: false };
  }

  // Ya había valorado esta clase (índice único socio+sesión) → actualiza su
  // nota: reenviar el link o cambiar de opinión no duplica.
  if (error.code === '23505') {
    // Quien solo quería CREAR (el primer toque de «¿Qué tal la clase?») no
    // reescribe nada: ni la nota ni un comentario que ya hubiera.
    if (opciones.soloSiNueva) return { ok: true, actualizada: false, yaValorada: true };
    // La NOTA solo se cambia dentro del mismo mes (`puedeActualizarValoracion`):
    // con el mes cerrado puede estar ya en la nota publicada y cambiarla dejaría
    // ver el cambio de una sola alumna. El comentario sí se puede completar con la
    // misma nota: no entra en ninguna media ni lo ve la instructora. Tampoco se
    // reescribe la instructora: el voto se queda en el bloque en el que entró.
    const { data: previa, error: errPrevia } = await admin.from('valoraciones')
      .select('creado_en, puntuacion').eq('socio_id', p.socioId).eq('sesion_id', p.sesionId).maybeSingle();
    if (errPrevia) return { ok: false, status: 500, error: 'No se ha podido guardar tu valoración. Inténtalo de nuevo en unos segundos.', detalle: errPrevia };
    if (!previa || !puedeActualizarValoracion({ creadoEn: previa.creado_en as string, puntuacion: previa.puntuacion as number }, p.puntuacion, new Date())) {
      return { ok: false, status: 409, error: 'Ya valoraste esta clase y ese mes está cerrado: la nota ya no se puede cambiar.' };
    }
    const { error: errUpd } = await admin.from('valoraciones')
      .update({ puntuacion: p.puntuacion, comentario: p.comentario })
      .eq('socio_id', p.socioId).eq('sesion_id', p.sesionId);
    if (errUpd) return { ok: false, status: 500, error: 'No se ha podido guardar tu valoración. Inténtalo de nuevo en unos segundos.', detalle: errUpd };
    return { ok: true, actualizada: true };
  }
  return { ok: false, status: 500, error: 'No se ha podido guardar tu valoración. Inténtalo de nuevo en unos segundos.', detalle: error };
}
