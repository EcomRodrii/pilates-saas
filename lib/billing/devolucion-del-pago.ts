// ¿Lo cobrado en esta sesión de Checkout se ha devuelto entero? Solo entonces deja de contar como «ya pagado».
// Cuentan los reembolsos ya hechos: uno en marcha puede fallar (SEPA) y uno parcial no anula la compra.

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
