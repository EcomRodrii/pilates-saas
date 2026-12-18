import type { getSupabaseAdmin } from '../db/supabase-admin.ts';
// Relativos (`.ts`): así `node --test` puede ejecutar esta escritura con un cliente simulado.
import { puedeActualizarValoracion } from './agregado.ts';
import { esquemaPendiente, interpretarRegistro } from './elegibilidad.ts';

// La escritura de una valoración, compartida por las DOS puertas: el deep link
// del email (`/api/public/valorar`, token firmado) y la app de la alumna
// (`/api/public/valorar-clase`, JWT). Una sola forma de insertar y de resolver
// el «ya había valorado»: si mañana cambia la tabla, cambia aquí.

const uid = (): string => crypto.randomUUID().replace(/-/g, '').slice(0, 16);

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

  // Decisión + valoración + registro de la combinación, en UNA transacción de la base de datos
  // (`registrar_valoracion`, migración 20261218100000): una valoración por combinación (tipo de clase +
  // profesional), sin carreras entre canales y sin que un fallo deje una valoración sin registrar.
  let { data, error } = await admin.rpc('registrar_valoracion', {
    p_id: `val-${uid()}`, p_studio_id: p.studioId, p_socio_id: p.socioId, p_sesion_id: p.sesionId,
    p_tipo_clase_id: ses.tipo_clase_id ?? '', p_instructor_id: ses.instructor_id,
    p_puntuacion: p.puntuacion, p_comentario: p.comentario,
  });
  // Migración sin aplicar: se guarda como antes (una por cliente y clase; el índice único sigue valiendo).
  if (esquemaPendiente(error)) {
    ({ error } = await admin.from('valoraciones').insert({
      id: `val-${uid()}`, studio_id: p.studioId, instructor_id: ses.instructor_id, sesion_id: p.sesionId,
      socio_id: p.socioId, puntuacion: p.puntuacion, comentario: p.comentario,
    }));
    data = !error ? { resultado: 'creada' } : error.code === '23505' ? { resultado: 'misma_sesion_ya_valorada' } : null;
    if (error?.code === '23505') error = null;
  }
  const registro = interpretarRegistro(data, error);
  if (registro === 'creada') return { ok: true, actualizada: false };
  if (registro === 'combinacion-ya-valorada') {
    return { ok: false, status: 409, error: 'Ya valoraste esta clase con este profesional. Solo se valora una vez cada combinación.' };
  }
  if (registro === 'error') {
    return { ok: false, status: 500, error: 'No se ha podido guardar tu valoración. Inténtalo de nuevo en unos segundos.', detalle: error ?? data };
  }

  // Ya había valorado esta clase (índice único socio+sesión) → actualiza su
  // nota: reenviar el link o cambiar de opinión no duplica.
  {  // registro === 'misma-sesion-ya-valorada'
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
}
