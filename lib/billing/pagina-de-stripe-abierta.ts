/**
 * La página de pago de Stripe (Bizum) que ESTA pestaña abrió para una compra. Al volver sin haber terminado, esa página se
 * podía seguir pagando —el Bizum se aprueba en el móvil— a la vez que un cobro nuevo con tarjeta. Se guarda su id para que
 * el servidor la cierre antes de abrir otro (`cerrarPaginaDeStripeAnterior`).
 *
 * Vive en la pestaña, como los datos de la invitada: ni nombre ni correo, y el id solo sirve para esa página de pago.
 */
export const CLAVE_PAGINA_DE_STRIPE = 'tentare-pagina-de-stripe';

function leer(): Record<string, string> {
  try {
    const v = JSON.parse(sessionStorage.getItem(CLAVE_PAGINA_DE_STRIPE) ?? '{}') as Record<string, unknown> | null;
    return Object.fromEntries(Object.entries(v ?? {}).filter((e): e is [string, string] => typeof e[1] === 'string'));
  } catch { return {}; }
}

/** `compra`: el id de la clase que paga o, sin clase, el del plan. */
export function recordarPaginaDeStripe(compra: string, id: unknown) {
  if (typeof id !== 'string' || !id) return;
  try { sessionStorage.setItem(CLAVE_PAGINA_DE_STRIPE, JSON.stringify({ ...leer(), [compra]: id })); } catch { /* sin almacén: como antes */ }
}

export const paginaDeStripeAnterior = (compra: string): string | undefined => leer()[compra];

/** Sin `compra`, todas: al cerrar sesión o cambiar de cuenta. */
export function olvidarPaginaDeStripe(compra?: string) {
  try {
    const { [compra ?? '']: _esta, ...resto } = leer();
    if (compra && Object.keys(resto).length) sessionStorage.setItem(CLAVE_PAGINA_DE_STRIPE, JSON.stringify(resto));
    else sessionStorage.removeItem(CLAVE_PAGINA_DE_STRIPE);
  } catch { /* ídem */ }
}
