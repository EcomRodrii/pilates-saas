// ¿Lo cobrado en esta sesión de Checkout se ha devuelto entero? Solo entonces deja de contar como «ya pagado».
// Cuentan los reembolsos ya hechos: uno en marcha puede fallar (SEPA) y uno parcial no anula la compra.

import { queHacerConCobroRepetido } from './pago-anterior.ts';

export type Devolucion = 'devuelto' | 'vigente' | 'no-se-sabe';

export interface ReembolsosStripe {
  refunds: {
    list(
      params: { payment_intent: string; limit: number }, opciones: { stripeAccount: string },
    ): PromiseLike<{ data: { status?: string | null; amount: number }[] }>;
  };
}

export async function devolucionDelPago(
  stripe: ReembolsosStripe, cuenta: string,
  sesion: { payment_intent?: string | { id?: string } | null; amount_total?: number | null },
): Promise<Devolucion> {
  const pi = typeof sesion.payment_intent === 'string' ? sesion.payment_intent : sesion.payment_intent?.id;
  const total = sesion.amount_total;
  if (!pi || !total) return 'vigente';
  try {
    const { data } = await stripe.refunds.list({ payment_intent: pi, limit: 100 }, { stripeAccount: cuenta });
    const suma = (estados: string[]) => data.reduce((t, r) => (estados.includes(r.status ?? '') ? t + r.amount : t), 0);
    const hecho = suma(['succeeded']);
    if (hecho >= total) return 'devuelto';
    return hecho + suma(['pending', 'requires_action']) >= total ? 'no-se-sabe' : 'vigente';
  } catch (e) {
    console.error('[devolucion-del-pago]', pi, e instanceof Error ? e.message : e);
    return 'no-se-sabe';
  }
}

/**
 * Lo mismo para un cobro de la app (`latest_charge` expandido). Stripe marca el cargo como devuelto en cuanto se
 * pide el reembolso, aunque luego falle: la marca sola no basta.
 */
export async function devolucionDelCobro(
  stripe: ReembolsosStripe, cuenta: string,
  pi: { id: string; latest_charge?: string | { refunded?: boolean; amount?: number } | null },
): Promise<Devolucion> {
  const cargo = pi.latest_charge;
  if (!cargo || typeof cargo !== 'object' || cargo.refunded !== true) return 'vigente';
  return devolucionDelPago(stripe, cuenta, { payment_intent: pi.id, amount_total: cargo.amount });
}

/**
 * La repetición del mismo intento en la app: qué hacer con el cobro que Stripe devuelve otra vez. Con el reembolso
 * sin completar, ni se le entrega ese cobro ni se abre otro.
 */
export async function queHacerConRepetidoDeApp(
  stripe: ReembolsosStripe, cuenta: string,
  actual: (Parameters<typeof devolucionDelCobro>[2] & { status: string; created?: number }) | null, ahora: Date,
): Promise<ReturnType<typeof queHacerConCobroRepetido> | 'sin-confirmar'> {
  const devolucion = actual ? await devolucionDelCobro(stripe, cuenta, actual) : 'vigente';
  if (devolucion === 'no-se-sabe') return 'sin-confirmar';
  return queHacerConCobroRepetido(actual?.status, { creadoEnSeg: actual?.created ?? null, ahora, reembolsado: devolucion === 'devuelto' });
}

type SesionCobrada = Parameters<typeof devolucionDelPago>[2];

/** Las devoluciones de las compras anteriores, recordando si alguna no se pudo confirmar (para no decir otra cosa). */
export function vigiaDeDevoluciones(stripe: ReembolsosStripe, cuenta: string) {
  let dudosa = false;
  return {
    devolucion: async (sesion: SesionCobrada): Promise<Devolucion> => {
      const d = await devolucionDelPago(stripe, cuenta, sesion);
      if (d === 'no-se-sabe') dudosa = true;
      return d;
    },
    sinConfirmar: () => dudosa,
  };
}

/** Para quien va a pagar con una compra anterior cuya devolución no se puede confirmar: ni «pagado» ni «devuelto». */
export const MENSAJE_DEVOLUCION_SIN_CONFIRMAR =
  'Hay una compra anterior con una devolución que todavía no podemos confirmar, así que no hemos abierto otro pago. Inténtalo más tarde o consulta al estudio.';
