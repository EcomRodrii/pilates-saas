/**
 * Un pago que se quedó cobrándose cuando la página se cerró o cambió de cuenta.
 *
 * El cobro sigue en Stripe y lo entrega el webhook, pero en pantalla no quedaba
 * nada: la persona volvía sin saber si había pagado, y lo natural era pagar otra
 * vez. Se apunta mientras el banco decide y se le dice a ELLA al volver.
 *
 * De una cuenta se guarda en el dispositivo una huella y la hora: ni nombre, ni
 * email, ni el identificador del cobro. Sin cuenta no hay forma de reconocer a
 * nadie, así que la nota vive solo en su pestaña.
 */
export const CLAVE_PAGO_A_MEDIAS = 'reservar-pago-a-medias';
const VIGENCIA_MS = 24 * 60 * 60 * 1000;
const SIN_CUENTA = 'invitada';

type Almacen = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export interface Almacenes { dispositivo: Almacen; pestana: Almacen }

/** FNV-1a: no hace falta que sea secreta, solo no guardar el id tal cual. */
function huella(cuenta: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < cuenta.length; i++) h = Math.imul(h ^ cuenta.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

function leer(a: Almacen, ahora: number): Record<string, number> {
  try {
    const notas = JSON.parse(a.getItem(CLAVE_PAGO_A_MEDIAS) ?? '{}') as Record<string, unknown> | null;
    return Object.fromEntries(Object.entries(notas ?? {})
      .filter((n): n is [string, number] => typeof n[1] === 'number' && ahora - n[1] <= VIGENCIA_MS));
  } catch { return {}; }
}

function escribir(a: Almacen, notas: Record<string, number>) {
  if (Object.keys(notas).length) a.setItem(CLAVE_PAGO_A_MEDIAS, JSON.stringify(notas)); else a.removeItem(CLAVE_PAGO_A_MEDIAS);
}

const sitio = (cuenta: string | null, s: Almacenes): [Almacen, string] => (cuenta ? [s.dispositivo, huella(cuenta)] : [s.pestana, SIN_CUENTA]);

export function apuntarPagoEnMarcha(cuenta: string | null, s: Almacenes, ahora: number) {
  const [a, quien] = sitio(cuenta, s);
  escribir(a, { ...leer(a, ahora), [quien]: ahora });
}

/** Solo la suya: la de otra cuenta sigue esperándola. */
export function olvidarPagoEnMarcha(cuenta: string | null, s: Almacenes, ahora: number) {
  const [a, quien] = sitio(cuenta, s);
  const { [quien]: _suya, ...resto } = leer(a, ahora);
  escribir(a, resto);
}

/** `suyo`: dejó un pago a medias esta misma persona. `ajeno`: solo lo dejó otra. */
export function pagoAMedias(cuenta: string | null, s: Almacenes, ahora: number): 'suyo' | 'ajeno' | null {
  const [a, quien] = sitio(cuenta, s);
  if (quien in leer(a, ahora)) return 'suyo';
  return Object.keys({ ...leer(s.dispositivo, ahora), ...leer(s.pestana, ahora) }).length ? 'ajeno' : null;
}
