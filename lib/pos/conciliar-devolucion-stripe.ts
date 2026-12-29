/**
 * Antes de pedir a Stripe un reembolso de la Caja, se mira lo que Stripe ya tiene devuelto de ese cobro. Si un intento
 * anterior (o alguien desde Stripe) devolvió dinero que no llegó a las líneas de la venta, repetir lo devolvería dos veces:
 * la clave de idempotencia sola no basta (caduca en 24 h).
 */
import { createHash } from 'node:crypto';

export type LineaLibro = { total: number | string; cantidad: number; devuelta_cantidad: number };
export type Reembolso = { amount: number; currency: string; status: string | null; metadata?: Record<string, string> | null };
/** Estados de los que un reembolso ya no se mueve. Solo `succeeded` es dinero devuelto. */
const FINALES: readonly (string | null)[] = ['succeeded', 'failed', 'canceled'];

/** El reembolso tal como está AHORA en Stripe, ¿es el que se pidió y está confirmado? Ante la duda, no se apunta nada. */
export function comprobarReembolso(p: {
  reembolso: Reembolso & { payment_intent?: string | { id: string } | null };
  pedido: number; pago: string; studioId: string; ventaId: string;
}): 'confirmado' | 'esperar' | 'revisar' {
  const r = p.reembolso;
  if (r.status === 'pending' || r.status === 'requires_action') return 'esperar';
  const cobro = typeof r.payment_intent === 'string' ? r.payment_intent : r.payment_intent?.id;
  return r.status === 'succeeded' && r.amount === p.pedido && r.currency === 'eur' && cobro === p.pago
    && r.metadata?.studioId === p.studioId && r.metadata?.ventaId === p.ventaId ? 'confirmado' : 'revisar';
}

export const AVISO_REEMBOLSO: Record<'esperar' | 'revisar', string> = {
  esperar: 'Stripe todavía no ha confirmado un reembolso de esta venta. Aquí no se ha apuntado nada. No hagas otro: vuelve a mirarlo más tarde.',
  revisar: 'Stripe no confirma ese reembolso. Aquí no se ha apuntado nada. Revísalo en Stripe antes de repetir.',
};

/** Céntimos que las LÍNEAS dan por devueltos, con el mismo redondeo que `devolver_venta_pos`. No vale
 *  `importe_devuelto`: el aviso de Stripe lo sube aunque las líneas no se hayan apuntado. */
export function devueltoEnLineas(lineas: readonly LineaLibro[]): number {
  return lineas.reduce((suma, l) => {
    const total = Math.round(Number(l.total) * 100);
    return suma + (l.devuelta_cantidad >= l.cantidad ? total : Math.round(total / l.cantidad) * l.devuelta_cantidad);
  }, 0);
}

/** Identifica la devolución pedida: lo que ya constaba apuntado y qué se devuelve. Igual en cada reintento. */
export function firmaDevolucion(enLineas: number, lineas: readonly { lineaId: string; cantidad: number }[] | null): string {
  const que = lineas?.length ? lineas.map((l) => `${l.lineaId}:${l.cantidad}`).sort().join(',') : 'todo';
  return createHash('sha256').update(`${enLineas}|${que}`).digest('hex').slice(0, 32);
}

/** Céntimos que Stripe tiene devueltos de verdad: solo lo confirmado. */
export function devueltoEnStripe(reembolsos: readonly Reembolso[]): number {
  return reembolsos.filter((r) => r.status === 'succeeded').reduce((s, r) => s + r.amount, 0);
}

export type Decision = { tipo: 'devolver' } | { tipo: 'apuntar' } | { tipo: 'esperar' } | { tipo: 'revisar'; sinApuntar: number };

/** Importes en céntimos. `apuntar`: el dinero de ESTA misma devolución ya salió y solo falta escribirlo. */
export function decidirDevolucionStripe(p: {
  reembolsos: readonly Reembolso[]; enLineas: number; enVenta: number; pedido: number; firma: string;
  studioId: string; ventaId: string;
}): Decision {
  // Con uno sin resolver no se pide otro ni se apunta nada.
  if (p.reembolsos.some((r) => !FINALES.includes(r.status))) return { tipo: 'esperar' };
  const fallido = (r: Reembolso) => r.status === 'failed' || r.status === 'canceled';
  const suma = (rs: readonly Reembolso[]) => rs.reduce((s, r) => s + r.amount, 0);
  const vivos = p.reembolsos.filter((r) => !fallido(r));
  // Un reembolso que falló pudo quedar apuntado en las líneas: se descuenta para que no tape otro sin apuntar.
  const sinApuntar = suma(vivos) - Math.max(0, p.enLineas - suma(p.reembolsos.filter(fallido)));
  if (sinApuntar <= 0) return { tipo: 'devolver' };
  const deEsta = suma(vivos.filter((r) => r.currency === 'eur' && r.metadata?.firma === p.firma
    && r.metadata?.studioId === p.studioId && r.metadata?.ventaId === p.ventaId));
  // El aviso de Stripe puede haber subido ya el total de la venta con ESTA devolución: la base no lo suma otra vez
  // (migr 20261229130000). Cualquier otra cifra no cuadra y la mira una persona.
  return sinApuntar === p.pedido && deEsta === p.pedido && (p.enVenta === p.enLineas || p.enVenta === p.enLineas + p.pedido)
    ? { tipo: 'apuntar' } : { tipo: 'revisar', sinApuntar };
}
