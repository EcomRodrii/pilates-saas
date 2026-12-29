/**
 * Antes de pedir a Stripe un reembolso de la Caja, se mira lo que Stripe ya tiene devuelto de ese cobro. Si un intento
 * anterior (o alguien desde Stripe) devolvió dinero que no llegó a las líneas de la venta, repetir lo devolvería dos veces:
 * la clave de idempotencia sola no basta (caduca en 24 h).
 */
import { createHash } from 'node:crypto';

export type LineaLibro = { total: number | string; cantidad: number; devuelta_cantidad: number };
export type Reembolso = { amount: number; status: string | null; metadata?: Record<string, string> | null };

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

export type Decision = { tipo: 'devolver' } | { tipo: 'apuntar' } | { tipo: 'revisar'; sinApuntar: number };

/** Importes en céntimos. `apuntar`: el dinero de ESTA misma devolución ya salió y solo falta escribirlo. */
export function decidirDevolucionStripe(p: {
  reembolsos: readonly Reembolso[]; enLineas: number; enVenta: number; pedido: number; firma: string;
}): Decision {
  const fallido = (r: Reembolso) => r.status === 'failed' || r.status === 'canceled';
  const suma = (rs: readonly Reembolso[]) => rs.reduce((s, r) => s + r.amount, 0);
  const vivos = p.reembolsos.filter((r) => !fallido(r));
  // Un reembolso que falló pudo quedar apuntado en las líneas: se descuenta para que no tape otro sin apuntar.
  const sinApuntar = suma(vivos) - Math.max(0, p.enLineas - suma(p.reembolsos.filter(fallido)));
  if (sinApuntar <= 0) return { tipo: 'devolver' };
  const deEsta = vivos.filter((r) => r.metadata?.firma === p.firma).reduce((s, r) => s + r.amount, 0);
  // Si el total de la venta ya lo subió el aviso de Stripe, apuntar lo sumaría otra vez.
  return sinApuntar === p.pedido && deEsta === p.pedido && p.enVenta === p.enLineas
    ? { tipo: 'apuntar' } : { tipo: 'revisar', sinApuntar };
}
