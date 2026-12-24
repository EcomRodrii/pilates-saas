/**
 * Un pago que se quedó cobrándose cuando la página se cerró o cambió de cuenta.
 *
 * El cobro sigue en Stripe y lo entrega el webhook, pero en pantalla no quedaba
 * nada: la persona volvía sin saber si había pagado, y lo natural era pagar otra
 * vez. Se apunta mientras el banco decide y se le dice a ELLA al volver.
 *
 * Solo se guarda una huella de la cuenta y la hora: ni nombre, ni email, ni el
 * identificador del cobro. A otra persona no se le enseña nada.
 */
const CLAVE = 'reservar-pago-a-medias';
const VIGENCIA_MS = 24 * 60 * 60 * 1000;
const SIN_CUENTA = 'invitada';

type Almacen = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** FNV-1a: no hace falta que sea secreta, solo no guardar el id tal cual. */
function huella(cuenta: string | null): string {
  if (!cuenta) return SIN_CUENTA;
  let h = 0x811c9dc5;
  for (let i = 0; i < cuenta.length; i++) h = Math.imul(h ^ cuenta.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

export function apuntarPagoEnMarcha(cuenta: string | null, almacen: Almacen, ahora: number) {
  almacen.setItem(CLAVE, JSON.stringify({ de: huella(cuenta), en: ahora }));
}

export function olvidarPagoEnMarcha(almacen: Almacen) { almacen.removeItem(CLAVE); }

/** `suyo`: dejó un pago a medias esta misma cuenta. `ajeno`: lo dejó otra. */
export function pagoAMedias(cuenta: string | null, almacen: Almacen, ahora: number): 'suyo' | 'ajeno' | null {
  let nota: { de?: unknown; en?: unknown } | null = null;
  try { nota = JSON.parse(almacen.getItem(CLAVE) ?? 'null') as typeof nota; } catch { return null; }
  if (!nota || typeof nota.en !== 'number' || ahora - nota.en > VIGENCIA_MS) return null;
  return nota.de === huella(cuenta) ? 'suyo' : 'ajeno';
}
