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

export interface SuscripcionDelCliente { id: string; status: string }

/** Cobrando o a punto: `unpaid` e `incomplete` no sostienen a nadie. */
const SOSTIENEN = ['active', 'trialing', 'past_due'];

/**
 * Qué hacer cuando Stripe avisa de una suscripción que ya no está viva.
 *   · `ignorar`: es otra, y la guardada sigue viva (se canceló una repetida).
 *   · `{ sustituta }`: queda otra viva del mismo (la repetida pisó la guardada): manda esa.
 *   · `aplicar`: no queda ninguna.
 */
export async function queHacerConUnaMuerte(
  stripe: {
    /** `null` = esa suscripción no existe en Stripe. */
    estadoDe: (id: string) => Promise<string | null>;
    /** Las del mismo cliente que además son del mismo estudio o cadena. */
    otrasDelMismo: () => Promise<readonly SuscripcionDelCliente[]>;
  },
  guardadaId: string | null,
  sub: { id: string; status: string },
): Promise<'aplicar' | 'ignorar' | { sustituta: string }> {
  if (ESTADOS_VIVOS.includes(sub.status)) return 'aplicar';
  if (guardadaId && guardadaId !== sub.id) {
    const estado = await stripe.estadoDe(guardadaId);
    if (estado !== null && ESTADOS_VIVOS.includes(estado)) return 'ignorar';
  }
  const otra = (await stripe.otrasDelMismo()).find((o) => o.id !== sub.id && SOSTIENEN.includes(o.status));
  return otra ? { sustituta: otra.id } : 'aplicar';
}
