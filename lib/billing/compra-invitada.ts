// I-124/I-125: un plan comprado sin ficha no dejaba rastro, y la supresión de esa persona no podía saber que había un
// cobro a medias. Cada llamada que crea algo cobrable deja su fila ANTES: sin fila no se llama a Stripe. Solo la
// huella del correo, sin importes.
import type { SupabaseClient } from '@supabase/supabase-js';
import { quienPaga } from './clave-checkout-embebido';
import { idsDe } from './ids-compra';

const TABLA = 'compras_invitada';
const YA_ANOTADO = '23505';

/**
 * Envuelve la creación de una sesión o un cobro. Una fila por intento: si no se llega a anotar qué se creó, se queda
 * sin referencia y la supresión la trata como no comprobable. Repetir un intento que devuelve el mismo objeto no
 * duplica. `invitada: null` = compra con ficha o de recibo: no se anota.
 */
export async function crearConRegistro<T extends { id: string }>(
  admin: SupabaseClient, invitada: { studioId: string; email: string | null } | null, crear: () => Promise<T>,
): Promise<T> {
  if (!invitada) return crear();
  const id = globalThis.crypto.randomUUID();
  const { error } = await admin.from(TABLA)
    .insert({ id, studio_id: invitada.studioId, pagador: quienPaga(null, invitada.email) });
  if (error) throw new Error(`No se pudo registrar la compra antes de crear el pago: ${error.message}`);
  let creado: T;
  try {
    creado = await crear();
  } catch (e) {
    // Stripe rechazó la petición: no se creó nada y la fila sobra. Cualquier otro fallo (red, plazo, 5xx) es
    // ambiguo y la fila se queda como no comprobable.
    if ((e as { type?: string } | null)?.type === 'StripeInvalidRequestError') await descartar(admin, invitada.studioId, id);
    throw e;
  }
  await anotar(admin, invitada.studioId, id, creado.id);
  return creado;
}

/** Nunca lanza: el cobro ya existe, y sin referencia la fila sigue contando como no comprobable. */
async function anotar(admin: SupabaseClient, studioId: string, id: string, referencia: string) {
  try {
    const { error } = await admin.from(TABLA)
      .update({ referencia, recibo_id: idsDe(referencia).reciboId }).eq('studio_id', studioId).eq('id', id);
    // Ese cobro ya tiene su fila (Stripe repitió la respuesta): esta sobra.
    if (error?.code === YA_ANOTADO) await descartar(admin, studioId, id);
    else if (error) console.error('[compra-invitada] no se pudo anotar el cobro', studioId, error.message);
  } catch (e) {
    console.error('[compra-invitada] no se pudo anotar el cobro', studioId, e);
  }
}

/** Nunca lanza: si no se puede quitar, la fila de más solo pide una revisión a mano. */
async function descartar(admin: SupabaseClient, studioId: string, id: string) {
  try {
    const { error } = await admin.from(TABLA).delete().eq('studio_id', studioId).eq('id', id);
    if (error) console.error('[compra-invitada] no se pudo descartar el intento', studioId, error.message);
  } catch (e) {
    console.error('[compra-invitada] no se pudo descartar el intento', studioId, e);
  }
}
