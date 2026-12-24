/** Lo que escribe una invitada en /reservar, para no perderlo al recargar esa pestaña. Es de quien lo escribió. */
export const CLAVE_DATOS_INVITADA = 'reservar-datos-invitada';

export function olvidarDatosInvitada() {
  try { sessionStorage.removeItem(CLAVE_DATOS_INVITADA); } catch { /* inaccesible: no había nada guardado */ }
}
