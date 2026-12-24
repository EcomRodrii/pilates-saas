// Con varias suscripciones en juego (cadena y sede, o una duplicada), cuál es la que cuenta.

import { cadenaPagaSusSedes } from './sede-incluida-en-cadena.ts';
import { ESTADOS_VIVOS } from './checkout-saas-previo.ts';

export interface SuscripcionGuardada { subscriptionId: string | null; customerId: string | null }

/**
 * La que enseña y gestiona «Mi suscripción». La de la cadena manda mientras esté viva; cancelada, la
 * sede vuelve a la suya (si no tiene ninguna, se sigue enseñando la de la cadena).
 */
export function suscripcionQueManda(
  sede: SuscripcionGuardada,
  cadena: (SuscripcionGuardada & { estado: string | null }) | null,
): SuscripcionGuardada & { esCadena: boolean } {
  if (cadena?.subscriptionId && (cadenaPagaSusSedes(cadena.estado) || !sede.subscriptionId)) {
    return { subscriptionId: cadena.subscriptionId, customerId: cadena.customerId ?? sede.customerId, esCadena: true };
  }
  return { ...sede, esCadena: false };
}

/**
 * ¿Este aviso de Stripe es la muerte de una suscripción que NO es la del estudio, y la suya sigue viva?
 * Entonces no se toca el estado: cancelar la duplicada dejaba el estudio como cancelado.
 */
export async function esBajaDeUnaDuplicada(
  estadoDe: (id: string) => Promise<string | null>,
  guardadaId: string | null,
  sub: { id: string; status: string },
): Promise<boolean> {
  if (!guardadaId || guardadaId === sub.id || ESTADOS_VIVOS.includes(sub.status)) return false;
  const estado = await estadoDe(guardadaId);
  return estado !== null && ESTADOS_VIVOS.includes(estado);
}
