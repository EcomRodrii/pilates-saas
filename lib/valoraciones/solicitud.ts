// Relativos (`.ts`) a propósito: así los carga también `supabase/tests/` con `node --test` contra Postgres real.
import type { getSupabaseAdmin } from '../db/supabase-admin.ts';
import { claveCombinacion, decidirPeticion, esquemaPendiente, type Combinacion, type EstadoSolicitud, type MotivoNoPedir } from './elegibilidad.ts';

const uid = (): string => crypto.randomUUID().replace(/-/g, '').slice(0, 16);

// La FUENTE ÚNICA de las peticiones de valoración (`valoraciones_solicitudes`, migración 20261218100000).
// La app (tarjeta de Inicio y aviso del móvil) y el correo de Resend piden por aquí: la combinación
// (estudio, cliente, tipo de clase, profesional) se reclama con un INSERT … ON CONFLICT DO NOTHING sobre un
// UNIQUE, así que dos procesos a la vez no pueden pedir lo mismo ni dos veces.

type Admin = NonNullable<ReturnType<typeof getSupabaseAdmin>>;

export interface Solicitud {
  id: string; canal: 'APP' | 'CORREO'; estado: EstadoSolicitud; sesionId: string | null; valoracionId: string | null;
}

const COLUMNAS = 'id, estado, sesion_id, valoracion_id, canal';
const aSolicitud = (f: { id: string; estado: string; sesion_id: string | null; valoracion_id: string | null; canal: string }): Solicitud => (
  { id: f.id, canal: f.canal === 'CORREO' ? 'CORREO' : 'APP', estado: f.estado as EstadoSolicitud, sesionId: f.sesion_id, valoracionId: f.valoracion_id });

/** ¿Está aplicado el esquema de las peticiones? Un error que no sea «no existe» se propaga (no se adivina). */
export async function hayEsquemaSolicitudes(admin: Admin): Promise<boolean> {
  const { error } = await admin.from('valoraciones_solicitudes').select('id').limit(1);
  if (!error) return true;
  if (esquemaPendiente(error)) return false;
  throw new Error(error.message);
}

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
export async function reclamarPeticion(admin: Admin, p: Combinacion & { sesionId: string; estadoReserva: string | null | undefined; canal: 'APP' | 'CORREO' }):
  Promise<{ ganada: true; solicitud: Solicitud } | { ganada: false; motivo: MotivoNoPedir }> {
  const previa = await solicitudDeCombinacion(admin, p);
  const decision = decidirPeticion({ estadoReserva: p.estadoReserva, combinacion: p, existente: previa });
  if (!decision.pedir) return { ganada: false, motivo: decision.motivo };
  const { data, error } = await admin.from('valoraciones_solicitudes').upsert({
    id: `vsol-${uid()}`, studio_id: p.studioId, socio_id: p.socioId, tipo_clase_id: p.tipoClaseId as string,
    instructor_id: p.instructorId as string, sesion_id: p.sesionId, estado: 'PENDIENTE', canal: p.canal,
  }, { onConflict: 'studio_id,socio_id,tipo_clase_id,instructor_id', ignoreDuplicates: true }).select(COLUMNAS);
  if (error) throw new Error(error.message);
  // `ignoreDuplicates`: si otro proceso la reclamó entre la lectura y aquí, no devuelve filas.
  if (!data || data.length === 0) return { ganada: false, motivo: 'ya-pedida' };
  return { ganada: true, solicitud: aSolicitud(data[0]) };
}

/** Resend recuerda una clave de idempotencia 24 h: pasado esto, repetir ya no está protegido. */
export const VENTANA_REENVIO_MS = 23 * 3600_000;

/**
 * Reclama el ENVÍO del correo de esa petición, solo si sigue pendiente y la distribuye el correo. Se llama justo antes;
 * `true` = esta llamada se lo quedó.
 */
export async function reclamarEnvioCorreo(admin: Admin, solicitudId: string, tanda: string = new Date().toISOString()): Promise<boolean> {
  const { data, error } = await admin.from('valoraciones_solicitudes')
    .update({ correo_enviado_en: tanda })
    .eq('id', solicitudId).eq('estado', 'PENDIENTE').eq('canal', 'CORREO').is('correo_enviado_en', null).select('id');
  if (error) throw new Error(error.message);
  return !!data && data.length > 0;
}

/**
 * Por qué no se pudo reclamar:
 *  · `retomada`: lo reclamó ESTA tanda y no llegó a confirmar; se repite con la misma clave, dentro de la ventana.
 *  · `incierta`: reclamado y sin poder saber si salió (otra tanda, o fuera de la ventana). No se envía: se concilia.
 *  · `no_toca`: ya valorada, descartada o de la app.
 */
export async function situacionEnvioCorreo(admin: Admin, solicitudId: string, tanda: string): Promise<'retomada' | 'incierta' | 'no_toca'> {
  const pendiente = () => admin.from('valoraciones_solicitudes')
    .select('id').eq('id', solicitudId).eq('estado', 'PENDIENTE').eq('canal', 'CORREO');
  const viva = await pendiente();
  if (viva.error) throw new Error(viva.error.message);
  if (!viva.data?.length) return 'no_toca';
  const mia = await pendiente().eq('correo_enviado_en', tanda);
  if (mia.error) throw new Error(mia.error.message);
  return mia.data?.length && Date.now() - Date.parse(tanda) < VENTANA_REENVIO_MS ? 'retomada' : 'incierta';
}

/** Si el envío falló de verdad (y se va a reintentar), se libera para que el reintento pueda enviar. */
export async function liberarEnvioCorreo(admin: Admin, solicitudId: string): Promise<void> {
  await admin.from('valoraciones_solicitudes').update({ correo_enviado_en: null }).eq('id', solicitudId).eq('estado', 'PENDIENTE');
}

/** «Ahora no»: solo una petición PENDIENTE pasa a DESCARTADA, y de ahí no se vuelve a pedir esa combinación. */
export async function descartarPeticion(admin: Admin, p: { studioId: string; socioId: string; sesionId: string }): Promise<boolean> {
  const { data, error } = await admin.from('valoraciones_solicitudes')
    .update({ estado: 'DESCARTADA', resuelta_en: new Date().toISOString() })
    .eq('studio_id', p.studioId).eq('socio_id', p.socioId).eq('sesion_id', p.sesionId).eq('estado', 'PENDIENTE').select('id');
  if (error) throw new Error(error.message);
  return !!data && data.length > 0;
}
