import 'server-only';
import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { estadoContador, leerTope, type EstadoContador } from './contador.ts';
import { entregadosDelMes } from './contador-servidor.ts';
import { reservasWhatsappAutorizadas } from './interruptor.ts';
import { contactoEnmascarado } from './pausadas.ts';

// Lo que contesta `/api/whatsapp/conversaciones`, separado de la ruta para poder probarlo. `studioId` llega SIEMPRE de la sesión.
//
// Con el estudio sin autorizar (`WHATSAPP_RESERVAS_ACTIVO`) no se toca la base de datos: esas tablas pueden no existir todavía.
// Leer da una lista vacía, que es la verdad; reanudar se RECHAZA (409), porque decir «hecho» sin hacer nada sería mentir.
// Con el estudio autorizado, cualquier error sale a la vista (`fallo`): la ruta lo manda a Sentry y contesta 500.

export interface RespuestaPausadas { status: number; body: Record<string, unknown>; fallo?: { error: unknown; paso: string } }

const TABLA = 'whatsapp_conversaciones';
const noLeido = (error: unknown): RespuestaPausadas =>
  ({ status: 500, body: { error: 'No se han podido leer las conversaciones en espera' }, fallo: { error, paso: 'pausadas-leer' } });
const noReanudado = (error: unknown): RespuestaPausadas =>
  ({ status: 500, body: { error: 'No se ha podido reanudar' }, fallo: { error, paso: 'pausadas-reanudar' } });

const huella = (ref: string) => createHash('sha256').update(ref).digest('hex');

function pausadasDe(admin: SupabaseClient, studioId: string) {
  return admin.from(TABLA).select('contacto_ref, humano_hasta')
    .eq('studio_id', studioId).gt('humano_hasta', new Date().toISOString()).order('actualizada_en', { ascending: false }).limit(200);
}

export async function leerPausadas(admin: SupabaseClient, studioId: string, interruptor: string | undefined): Promise<RespuestaPausadas> {
  if (!reservasWhatsappAutorizadas(interruptor, studioId)) return { status: 200, body: { pausadas: [], disponible: false } };
  const { data, error } = await pausadasDe(admin, studioId);
  if (error) return noLeido(error);
  // Para reanudar va una huella de `contacto_ref`, que nunca sale del servidor. No la posición: con la lista cambiando se
  // reanudaría el chat de otra persona.
  return {
    status: 200,
    body: {
      disponible: true,
      pausadas: (data ?? []).map((f) => ({ id: huella(f.contacto_ref as string), contacto: contactoEnmascarado(f.contacto_ref as string) })),
    },
  };
}

/** `{ id }` reanuda esa conversación (la huella de la lectura); `{ todas: true }` reanuda todas las del estudio. */
export async function reanudarPausadas(
  admin: SupabaseClient, studioId: string, interruptor: string | undefined, cuerpo: { id?: unknown; todas?: unknown } | null,
): Promise<RespuestaPausadas> {
  if (!reservasWhatsappAutorizadas(interruptor, studioId)) {
    return { status: 409, body: { error: 'Las reservas por WhatsApp no están disponibles en tu estudio: no hay ninguna conversación que reanudar.' } };
  }
  const ahora = new Date().toISOString();
  const base = () => admin.from(TABLA).update({ humano_hasta: null, actualizada_en: ahora }).eq('studio_id', studioId).gt('humano_hasta', ahora);
  if (cuerpo?.todas === true) {
    const { error } = await base();
    return error ? noReanudado(error) : { status: 200, body: { ok: true } };
  }
  const id = cuerpo?.id;
  if (typeof id !== 'string' || !/^[0-9a-f]{64}$/.test(id)) return { status: 400, body: { error: 'Petición no válida' } };
  const { data: filas, error: errorLeer } = await pausadasDe(admin, studioId);
  // Un fallo al leer no es «ya no está pausada»: contestarlo así escondía el error.
  if (errorLeer) return noLeido(errorLeer);
  const ref = filas?.map((f) => f.contacto_ref as string).find((r) => huella(r) === id);
  if (!ref) return { status: 404, body: { error: 'Esa conversación ya no está pausada' } };
  const { error } = await base().eq('contacto_ref', ref);
  return error ? noReanudado(error) : { status: 200, body: { ok: true } };
}

/** El cupo del mes del número de ESTE estudio, para el panel. null = apagado o sin número. Lanza si no se puede leer. */
export async function leerContador(admin: SupabaseClient, studioId: string, interruptor: string | undefined): Promise<EstadoContador | null> {
  if (!reservasWhatsappAutorizadas(interruptor, studioId)) return null;
  const { data, error } = await admin.from('integraciones').select('phone_number_id, tope:config->>topeServicio')
    .eq('studio_id', studioId).eq('tipo', 'WHATSAPP').eq('activo', true).maybeSingle();
  if (error) throw new Error(`whatsapp: contador: ${error.message}`);
  if (!data?.phone_number_id) return null;
  // Solo el tope, sin traer el resto de la configuración (que lleva el token cifrado).
  const tope = leerTope((data.tope as string | null) ?? undefined);
  return estadoContador(await entregadosDelMes(admin, studioId, data.phone_number_id as string), tope);
}
