// La opción elegida en la «Reserva»: qué descuento se puede ENSEÑAR y si se puede confirmar. No calcula ningún cobro:
// el importe lo decide siempre el servidor.

import type { OpcionDeClase } from '../reservar/opciones-de-clase.ts';

/** Un código dado por bueno, con la opción y el importe para los que se preguntó. */
export interface CodigoDicho { codigo: string; planId: string; importe: number; descuento: number }

export const admiteCodigo = (op: OpcionDeClase | null): boolean => !!op && !op.gratis && !op.agotada && op.tipo !== 'prueba';

/** El código se preguntó para otra opción u otro importe: su descuento ya no vale y hay que volver a preguntar. */
export function codigoPorRevalidar(dicho: CodigoDicho | null, op: OpcionDeClase | null): boolean {
  return !!dicho && !!op && admiteCodigo(op) && (dicho.planId !== op.planId || dicho.importe !== op.importe);
}

export function descuentoVisible(dicho: CodigoDicho | null, op: OpcionDeClase | null): number {
  if (!dicho || !op || !admiteCodigo(op) || codigoPorRevalidar(dicho, op)) return 0;
  return Math.min(dicho.descuento, op.importe);
}

export function puedeConfirmar({ op, hayCondiciones, acepta, dicho }: {
  op: OpcionDeClase | null;
  /** El estudio tiene condiciones propias: sin la casilla marcada no se paga. */
  hayCondiciones: boolean;
  acepta: boolean;
  dicho: CodigoDicho | null;
}): boolean {
  if (!op || op.agotada) return false;
  if (hayCondiciones && !op.gratis && !acepta) return false;
  return !codigoPorRevalidar(dicho, op);
}
