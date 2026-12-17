import type { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { uid } from '@/lib/utils';
import { claveCombinacion, decidirPeticion, type Combinacion, type EstadoSolicitud, type MotivoNoPedir } from '@/lib/valoraciones/elegibilidad';

// La FUENTE ÚNICA de las peticiones de valoración (`valoraciones_solicitudes`, migración 20261218100000).
// La app (tarjeta de Inicio y aviso del móvil) y el correo de Resend piden por aquí: la combinación
// (estudio, cliente, tipo de clase, profesional) se reclama con un INSERT … ON CONFLICT DO NOTHING sobre un
// UNIQUE, así que dos procesos a la vez no pueden pedir lo mismo ni dos veces.

type Admin = NonNullable<ReturnType<typeof getSupabaseAdmin>>;

export interface Solicitud {
  id: string; estado: EstadoSolicitud; sesionId: string | null; valoracionId: string | null;
}

const COLUMNAS = 'id, estado, sesion_id, valoracion_id';
const aSolicitud = (f: { id: string; estado: string; sesion_id: string | null; valoracion_id: string | null }): Solicitud => (
  { id: f.id, estado: f.estado as EstadoSolicitud, sesionId: f.sesion_id, valoracionId: f.valoracion_id });

/** La fila de esa combinación (la haya pedido el correo o la app), o `null`. */
export async function solicitudDeCombinacion(admin: Admin, c: Combinacion): Promise<Solicitud | null> {
  if (!claveCombinacion(c)) return null;
  const { data, error } = await admin.from('valoraciones_solicitudes').select(COLUMNAS)
    .eq('studio_id', c.studioId).eq('socio_id', c.socioId).eq('tipo_clase_id', c.tipoClaseId as string).eq('instructor_id', c.instructorId as string)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? aSolicitud(data) : null;
}

/**
 * Reclama pedir esta combinación desde esta clase. `ganada: true` solo para quien la crea (único): quien
 * pierde la carrera, o llega con la combinación ya pedida, valorada o descartada, no pide nada.
 * `estadoReserva` ha de ser `ASISTIDA`: solo se pide tras una asistencia efectiva.
 */
export async function reclamarPeticion(admin: Admin, p: Combinacion & { sesionId: string; estadoReserva: string | null | undefined }):
  Promise<{ ganada: true; solicitud: Solicitud } | { ganada: false; motivo: MotivoNoPedir }> {
  const previa = await solicitudDeCombinacion(admin, p);
  const decision = decidirPeticion({ estadoReserva: p.estadoReserva, combinacion: p, existente: previa });
  if (!decision.pedir) return { ganada: false, motivo: decision.motivo };
  const { data, error } = await admin.from('valoraciones_solicitudes').upsert({
    id: `vsol-${uid()}`, studio_id: p.studioId, socio_id: p.socioId, tipo_clase_id: p.tipoClaseId as string,
    instructor_id: p.instructorId as string, sesion_id: p.sesionId, estado: 'PENDIENTE',
  }, { onConflict: 'studio_id,socio_id,tipo_clase_id,instructor_id', ignoreDuplicates: true }).select(COLUMNAS);
  if (error) throw new Error(error.message);
  // `ignoreDuplicates`: si otro proceso la reclamó entre la lectura y aquí, no devuelve filas.
  if (!data || data.length === 0) return { ganada: false, motivo: 'ya-pedida' };
  return { ganada: true, solicitud: aSolicitud(data[0]) };
}

/**
 * Tras guardar una valoración: la combinación pasa a VALORADA con ESTA valoración (la ve el otro canal y deja de
 * pedirla). Devuelve `false` si la combinación ya la había valorado OTRA clase a la vez: el UNIQUE decide quién
 * gana, y quien pierde borra la suya (una valoración por combinación, también con dos clases a la vez).
 */
export async function marcarValorada(admin: Admin, c: Combinacion & { sesionId: string; valoracionId: string }): Promise<boolean> {
  if (!claveCombinacion(c)) return true;
  const ahora = new Date().toISOString();
  const fila = () => admin.from('valoraciones_solicitudes').select('valoracion_id, estado')
    .eq('studio_id', c.studioId).eq('socio_id', c.socioId).eq('tipo_clase_id', c.tipoClaseId as string).eq('instructor_id', c.instructorId as string).maybeSingle();
  const { data: ganada, error } = await admin.from('valoraciones_solicitudes')
    .update({ estado: 'VALORADA', valoracion_id: c.valoracionId, sesion_id: c.sesionId, resuelta_en: ahora })
    .eq('studio_id', c.studioId).eq('socio_id', c.socioId).eq('tipo_clase_id', c.tipoClaseId as string).eq('instructor_id', c.instructorId as string)
    .neq('estado', 'VALORADA').select('id');
  if (error) throw new Error(error.message);
  if (ganada && ganada.length > 0) return true;
  const { data: actual, error: e1 } = await fila();
  if (e1) throw new Error(e1.message);
  if (actual) return actual.valoracion_id === c.valoracionId;
  // Sin fila previa (valoró por una puerta que no la había pedido): se registra ya como VALORADA.
  const { data: creada, error: e2 } = await admin.from('valoraciones_solicitudes').upsert({
    id: `vsol-${uid()}`, studio_id: c.studioId, socio_id: c.socioId, tipo_clase_id: c.tipoClaseId as string,
    instructor_id: c.instructorId as string, sesion_id: c.sesionId, estado: 'VALORADA', valoracion_id: c.valoracionId, resuelta_en: ahora,
  }, { onConflict: 'studio_id,socio_id,tipo_clase_id,instructor_id', ignoreDuplicates: true }).select('id');
  if (e2) throw new Error(e2.message);
  if (creada && creada.length > 0) return true;
  const { data: despues, error: e3 } = await fila();
  if (e3) throw new Error(e3.message);
  return despues?.valoracion_id === c.valoracionId;
}

/** «Ahora no»: solo una petición PENDIENTE pasa a DESCARTADA, y de ahí no se vuelve a pedir esa combinación. */
export async function descartarPeticion(admin: Admin, p: { studioId: string; socioId: string; sesionId: string }): Promise<boolean> {
  const { data, error } = await admin.from('valoraciones_solicitudes')
    .update({ estado: 'DESCARTADA', resuelta_en: new Date().toISOString() })
    .eq('studio_id', p.studioId).eq('socio_id', p.socioId).eq('sesion_id', p.sesionId).eq('estado', 'PENDIENTE').select('id');
  if (error) throw new Error(error.message);
  return !!data && data.length > 0;
}
