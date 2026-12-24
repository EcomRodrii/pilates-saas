import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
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

function pausadasDe(admin: SupabaseClient, studioId: string) {
  return admin.from(TABLA).select('contacto_ref, humano_hasta')
    .eq('studio_id', studioId).gt('humano_hasta', new Date().toISOString()).order('humano_hasta', { ascending: false }).limit(50);
}

export async function leerPausadas(admin: SupabaseClient, studioId: string, interruptor: string | undefined): Promise<RespuestaPausadas> {
  if (!reservasWhatsappAutorizadas(interruptor, studioId)) return { status: 200, body: { pausadas: [], disponible: false } };
  const { data, error } = await pausadasDe(admin, studioId);
  if (error) return noLeido(error);
  // El índice (posición) es la referencia para reanudar: el cliente nunca recibe ni devuelve `contacto_ref`.
  return {
    status: 200,
    body: {
      disponible: true,
      pausadas: (data ?? []).map((f, i) => ({ n: i, contacto: contactoEnmascarado(f.contacto_ref as string), hasta: f.humano_hasta as string })),
    },
  };
}

/** `{ n }` reanuda esa conversación (la posición de la lectura); `{ todas: true }` reanuda todas las del estudio. */
export async function reanudarPausadas(
  admin: SupabaseClient, studioId: string, interruptor: string | undefined, cuerpo: { n?: unknown; todas?: unknown } | null,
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
  const n = cuerpo?.n;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 49) return { status: 400, body: { error: 'Petición no válida' } };
  const { data: filas, error: errorLeer } = await pausadasDe(admin, studioId);
  // Un fallo al leer no es «ya no está pausada»: contestarlo así escondía el error.
  if (errorLeer) return noLeido(errorLeer);
  const ref = filas?.[n]?.contacto_ref as string | undefined;
  if (!ref) return { status: 404, body: { error: 'Esa conversación ya no está pausada' } };
  const { error } = await base().eq('contacto_ref', ref);
  return error ? noReanudado(error) : { status: 200, body: { ok: true } };
}
