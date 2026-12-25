// Cuándo calla el bot. PURO (sin base de datos ni red).
import { telefonoE164 } from '../decision/mensajes-socia.ts';
import { BSUID_VALIDO, refBsuid, refTelefono } from './contacto.ts';

/** La pausa no caduca: se quita a mano en el panel. */
export const PAUSA_HASTA_REANUDAR = '9999-12-31T00:00:00.000Z';

/**
 * Un elemento de `value.message_echoes` (webhook `smb_message_echoes`): lo que el estudio escribe desde la app WhatsApp
 * Business. Los envíos por la API (los del bot) NO generan eco.
 * https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users
 */
export interface EcoMensaje { to?: string; to_user_id?: string; type?: string }

/** Las dos formas de nombrar a quien recibió la respuesta. */
export function refsDeEco(e: EcoMensaje): string[] {
  const telefono = e.to ? telefonoE164(e.to) : null;
  const crudo = e.to_user_id?.trim() ?? '';
  const bsuid = BSUID_VALIDO.test(crudo) ? crudo : null;
  return [bsuid ? refBsuid(bsuid) : null, telefono ? refTelefono(telefono) : null].filter((x): x is string => !!x);
}
