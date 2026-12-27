// I-124/I-125: un plan comprado sin ficha no dejaba rastro, y la supresión de esa persona no podía saber que había un
// cobro a medias. Se anota ANTES de crear el pago: sin anotación no se crea. Solo la huella del correo, sin importes.
import type { SupabaseClient } from '@supabase/supabase-js';
import { quienPaga } from './clave-checkout-embebido';
import { idsDe } from './ids-compra';

const TABLA = 'compras_invitada';

export const ERROR_SIN_REGISTRO = 'No hemos podido preparar el pago. Inténtalo en un momento: no te hemos cobrado nada.';

/**
 * Idempotente por (estudio, clave del intento). Repetir el intento borra la referencia anterior: mientras no se anote
 * la nueva, la compra cuenta como no comprobable. `false` = no se ha guardado y NO se puede crear el pago.
 */
export async function registrarCompraInvitada(
  admin: SupabaseClient, p: { studioId: string; email: string | null; clave: string },
): Promise<boolean> {
  try {
    const { error } = await admin.from(TABLA).upsert({
      studio_id: p.studioId, clave: p.clave, pagador: quienPaga(null, p.email), referencia: null, recibo_id: null,
    }, { onConflict: 'studio_id,clave' });
    if (error) console.error('[compra-invitada] no se pudo registrar', p.studioId, error.message);
    return !error;
  } catch (e) {
    console.error('[compra-invitada] no se pudo registrar', p.studioId, e);
    return false;
  }
}

/**
 * Qué cobro es (`cs_…`/`pi_…`) y qué recibo lo entregaría. Si falla, la fila se queda sin referencia: la supresión la
 * trata como no comprobable, así que el cobro sigue adelante.
 */
export async function anotarCobroInvitada(
  admin: SupabaseClient, p: { studioId: string; clave: string; referencia: string },
): Promise<void> {
  try {
    const { error } = await admin.from(TABLA)
      .update({ referencia: p.referencia, recibo_id: idsDe(p.referencia).reciboId })
      .eq('studio_id', p.studioId).eq('clave', p.clave);
    if (error) console.error('[compra-invitada] no se pudo anotar el cobro', p.studioId, error.message);
  } catch (e) {
    console.error('[compra-invitada] no se pudo anotar el cobro', p.studioId, e);
  }
}
