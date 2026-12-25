import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { estadoContador, type EstadoContador } from './contador.ts';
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
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const noLeido = (error: unknown): RespuestaPausadas =>
  ({ status: 500, body: { error: 'No se han podido leer las conversaciones en espera' }, fallo: { error, paso: 'pausadas-leer' } });
const noReanudado = (error: unknown): RespuestaPausadas =>
  ({ status: 500, body: { error: 'No se ha podido reanudar' }, fallo: { error, paso: 'pausadas-reanudar' } });

function pausadasDe(admin: SupabaseClient, studioId: string) {
  return admin.from(TABLA).select('contacto_ref, grupo')
    .eq('studio_id', studioId).gt('humano_hasta', new Date().toISOString()).order('actualizada_en', { ascending: false }).limit(200);
}

export async function leerPausadas(admin: SupabaseClient, studioId: string, interruptor: string | undefined): Promise<RespuestaPausadas> {
  if (!reservasWhatsappAutorizadas(interruptor, studioId)) return { status: 200, body: { pausadas: [], disponible: false } };
  const { data, error } = await pausadasDe(admin, studioId);
  if (error) return noLeido(error);
  // Una entrada por persona (sus dos referencias comparten `grupo`), enseñando el teléfono si lo hay. Para reanudar va el
  // grupo, nunca `contacto_ref`; tampoco la posición: con la lista cambiando se reanudaría el chat de otra.
  const personas = new Map<string, string>();
  for (const f of data ?? []) {
    const ref = f.contacto_ref as string;
    if (!personas.has(f.grupo as string) || ref.startsWith('tel:')) personas.set(f.grupo as string, ref);
  }
  return {
    status: 200,
    body: {
      disponible: true,
      pausadas: [...personas].map(([id, ref]) => ({ id, contacto: contactoEnmascarado(ref) })),
    },
  };
}

/** `{ id }` reanuda esa conversación (el grupo de la lectura); `{ todas: true }` reanuda todas las del estudio. */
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
  if (typeof id !== 'string' || !UUID.test(id)) return { status: 400, body: { error: 'Petición no válida' } };
  const { data, error } = await base().eq('grupo', id).select('contacto_ref');
  if (error) return noReanudado(error);
  if (!data?.length) return { status: 404, body: { error: 'Esa conversación ya no está pausada' } };
  return { status: 200, body: { ok: true } };
}

/** El cupo del mes del número de ESTE estudio, para el panel. null = apagado o sin número. Lanza si no se puede leer. */
export async function leerContador(
  admin: SupabaseClient, studioId: string, interruptor: string | undefined, wa: { phoneId: string; topeServicio: number } | null,
): Promise<EstadoContador | null> {
  if (!wa || !reservasWhatsappAutorizadas(interruptor, studioId)) return null;
  return estadoContador(await entregadosDelMes(admin, studioId, wa.phoneId), wa.topeServicio);
}
