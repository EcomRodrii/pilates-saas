// La fecha en que se cobró de verdad, cuando se registra más tarde («lo de diciembre lo marco en enero»).
// Sirve al panel (topes del selector) y al servidor (que la vuelve a validar).
//
// Solo cambia `recibos.fecha_cobro`. La factura sale con la fecha en que se emite, `conciliado_en` guarda cuándo
// se registró de verdad, y un cobro de otro día no entra en la caja abierta hoy.

import { masDias } from '../utils.ts';

/** Hasta dónde se puede fechar hacia atrás. */
export const DIAS_ATRAS_FECHA_COBRO = 90;

export const fechaCobroMinima = (hoy: string): string => masDias(hoy, -DIAS_ATRAS_FECHA_COBRO);

/** `undefined` = hoy (no se manda nada). Un texto = una fecha anterior válida. `null` = no vale. */
export function fechaDeCobroPedida(valor: unknown, hoy: string): string | undefined | null {
  if (valor === undefined || valor === null || valor === '' || valor === hoy) return undefined;
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return null;
  // Un 31 de abril no existe: sumar cero días lo normalizaría a otro.
  if (masDias(valor, 0) !== valor) return null;
  return valor < hoy && valor >= fechaCobroMinima(hoy) ? valor : null;
}
