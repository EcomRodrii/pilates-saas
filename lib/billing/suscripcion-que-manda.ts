// Con varias suscripciones en juego (cadena y sede, o una duplicada), cuál es la que cuenta.

import { cadenaPagaSusSedes } from './sede-incluida-en-cadena.ts';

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

/** Cuánto sostiene a quien la tiene: cobrando > con un cobro fallido > parada por impago > muerta o sin pagar. */
const rango = (estado: string | null) =>
  estado === 'active' || estado === 'trialing' ? 3 : estado === 'past_due' ? 2 : estado === 'unpaid' ? 1 : 0;

/**
 * Qué hacer con el aviso de una suscripción que no está cobrando bien, cuando puede haber otra del mismo.
 *   · `ignorar`: la guardada es otra y está igual o mejor (se canceló o falló una repetida).
 *   · `{ sustituta }`: otra está mejor que la del aviso: manda esa.
 *   · `aplicar`: no hay nada mejor.
 */
export async function queHacerConUnAviso(
  stripe: {
    /** `null` = esa suscripción no existe en Stripe. */
    estadoDe: (id: string) => Promise<string | null>;
    /** Las del mismo cliente y del mismo estudio o cadena, con el primer pago confirmado. */
    otrasDelMismo: () => Promise<readonly SuscripcionDelCliente[]>;
  },
  guardadaId: string | null,
  sub: { id: string; status: string },
): Promise<'aplicar' | 'ignorar' | { sustituta: string }> {
  const propio = rango(sub.status);
  if (propio === 3) return 'aplicar';
  const guardada = guardadaId && guardadaId !== sub.id
    ? { id: guardadaId, rango: rango(await stripe.estadoDe(guardadaId)) }
    : null;
  // La guardada manda en caso de empate: no se cambia de suscripción sin ganar nada.
  if (guardada && guardada.rango > 0 && guardada.rango >= propio) return 'ignorar';
  let mejor: { id: string; rango: number } | null = null;
  for (const o of await stripe.otrasDelMismo()) {
    const r = rango(o.status);
    if (o.id !== sub.id && r > propio && r > (mejor?.rango ?? 0)) mejor = { id: o.id, rango: r };
  }
  return mejor ? { sustituta: mejor.id } : 'aplicar';
}
