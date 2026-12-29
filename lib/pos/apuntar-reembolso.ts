/**
 * ¿Puede apuntarse en la Caja este reembolso de Stripe sin devolver dinero? La lista es la de Stripe para el cobro de ESA
 * venta, en la cuenta de ESE estudio. Ante cualquier duda, no: lo mira una persona.
 *
 * Contrato para la interfaz (`POST /api/pos/devolucion/apuntar`, { ventaId, refundId, lineas }):
 *  · solo propietaria y recepción (403 al resto);
 *  · 200 { ok, importe, esTotal };
 *  · 409 { error, revisionManual }: `error` se enseña tal cual. Con `revisionManual` no se ofrece reintentar y se
 *    añade AVISO_REVISION_MANUAL. Con `dineroDevuelto`, `error` ya lo dice todo y no se añade nada.
 */
export const AVISO_REVISION_MANUAL = 'No se ha apuntado nada. Revísalo en Stripe antes de tocar esta venta.';

export type ReembolsoStripe = {
  id: string; amount: number; currency: string; status: string | null; metadata?: Record<string, string> | null;
};

export function comprobarApunte(p: {
  reembolsos: readonly ReembolsoStripe[]; refundId: string; studioId: string; ventaId: string;
  /** Céntimos que las líneas de la venta ya dan por devueltos. */
  enLineas: number;
}): { ok: true; importe: number } | { ok: false; motivo: string; revisionManual: boolean } {
  const no = (motivo: string, revisionManual = false) => ({ ok: false as const, motivo, revisionManual });
  const r = p.reembolsos.find((x) => x.id === p.refundId);
  if (!r) return no('Ese reembolso no es del cobro de esta venta.');
  if (r.status !== 'succeeded') return no('Stripe todavía no ha confirmado ese reembolso.');
  if (r.currency !== 'eur') return no('El reembolso no está en euros.');
  const de = r.metadata ?? {};
  if ((de.studioId && de.studioId !== p.studioId) || (de.ventaId && de.ventaId !== p.ventaId)) {
    return no('Ese reembolso consta de otra venta.', true);
  }
  if (p.reembolsos.some((x) => x.status === 'failed' || x.status === 'canceled')) {
    return no('Este cobro tiene un reembolso fallido o anulado.', true);
  }
  // Solo el dinero confirmado: uno pendiente aún puede fallar y no puede prestar su importe a otro.
  const sinApuntar = p.reembolsos.filter((x) => x.status === 'succeeded').reduce((s, x) => s + x.amount, 0) - p.enLineas;
  return r.amount <= sinApuntar ? { ok: true, importe: r.amount } : no('Ese dinero ya consta apuntado en la venta.');
}
