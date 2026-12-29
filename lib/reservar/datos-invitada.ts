import { CLAVE_PAGO_A_MEDIAS } from './pago-a-medias.ts';
import { olvidarPaginaDeStripe } from '../billing/pagina-de-stripe-abierta.ts';
import { olvidarIntentoDePago } from '../billing/intento-de-pago.ts';

/** Lo que escribe una invitada en /reservar, para no perderlo al recargar esa pestaña. Es de quien lo escribió. */
export const CLAVE_DATOS_INVITADA = 'reservar-datos-invitada';

export function olvidarDatosInvitada() {
  try { sessionStorage.removeItem(CLAVE_DATOS_INVITADA); } catch { /* inaccesible: no había nada guardado */ }
}

/** Al cerrar sesión o cambiar de cuenta: tampoco queda el pago que se dejó a medias sin cuenta en esta pestaña. */
export function olvidarRastroDeInvitada() {
  olvidarDatosInvitada();
  olvidarPaginaDeStripe();
  olvidarIntentoDePago();
  try { sessionStorage.removeItem(CLAVE_PAGO_A_MEDIAS); } catch { /* ídem */ }
}
