// Un bono combinado con la venta cerrada no se enseña como algo que se compra. La regla es la de la base
// (`estado_venta_tarifa`, migr 20261228131000) y la que manda es la suya: el cobro, la Caja y el alta la vuelven a
// preguntar. Esto solo evita ofrecer lo que van a rechazar.
//
// ⚠️ No mira `bonos_combinados_tarifa_cerrada`: mientras no se decida otra cosa, cerrada es oculta. Y ante la duda (no se ha
// podido leer el estudio) también: se deja de ofrecer un combinado, nunca una tarifa normal.
import { esDePagoUnico } from '../bolsas.ts';

/** Vale con la fila de la base o con el `PlanTarifa` ya mapeado. */
interface Tarifa { tipo?: string | null; activo?: boolean | null; repartoSesiones?: unknown; reparto_sesiones?: unknown }

/** `abierta`: `studios.bonos_combinados_venta_abierta`. Solo `true` abre. */
export function ventaCerrada(t: Tarifa, abierta: boolean | null | undefined): boolean {
  return abierta !== true && esDePagoUnico(null, { tipo: t.tipo, reparto: t.repartoSesiones ?? t.reparto_sesiones });
}

/**
 * ¿Se puede dejar «Disponible para vender»? Con la venta cerrada, solo la que ya lo estaba (`antes`, tal como está guardada). Una
 * publicada que nadie puede comprar hace que el estudio exija plan (`hayAlgoQueContratar`): si no vende otra cosa, sus clientas se
 * quedan sin poder reservar.
 */
export function publicable(t: Tarifa, abierta: boolean | null | undefined, antes?: Tarifa | null): boolean {
  return !ventaCerrada(t, abierta) || (antes?.activo === true && ventaCerrada(antes, abierta));
}

/**
 * ¿Guardar así sacaría de la venta algo que hoy se vende (web, mostrador o asignado desde el panel)? Pasa al convertir en
 * combinado un bono o una cuota con la venta cerrada: `publicable` lo dejaría oculto sin que nadie lo haya pedido. No se
 * guarda: para retirarlo se quita antes de la venta.
 */
export function retiraDeLaVenta(t: Tarifa, abierta: boolean | null | undefined, antes?: (Tarifa & { ventaInterna?: boolean | null }) | null): boolean {
  if (!antes || !(antes.activo === true || antes.ventaInterna === true)) return false;
  return ventaCerrada(t, abierta) && !ventaCerrada(antes, abierta);
}

export const AVISO_RETIRA_DE_LA_VENTA = 'Esta tarifa hoy se puede vender y la venta de bonos combinados está cerrada: al convertirla dejaría de venderse. Crea un bono combinado nuevo. Si además quieres retirar esta, déjala como estaba, quítala de la venta y guarda.';

export type EstadoDeVenta = 'A_LA_VENTA' | 'VENTA_CERRADA' | 'RETIRADA' | 'BORRADOR';

/** En qué está una tarifa para quien la gestiona. «Venta cerrada»: puesta a la venta, pero hoy no la puede comprar nadie. */
export function estadoDeVenta(t: Tarifa & { precio: number }, abierta: boolean | null | undefined): EstadoDeVenta {
  if (t.activo) return ventaCerrada(t, abierta) ? 'VENTA_CERRADA' : 'A_LA_VENTA';
  return t.precio > 0 ? 'RETIRADA' : 'BORRADOR';
}

/**
 * Las tarifas tal como se enseñan a quien compra. La cerrada NO se quita: sale con `activo: false`, que es lo que ya
 * filtra todo el que vende, y así quien la compró sigue viendo su nombre y lo que cubre. `ventaCerrada` la distingue de una
 * retirada: el estudio sigue exigiendo plan para reservar (`hayAlgoQueContratar`). La que ya estaba retirada o en borrador se
 * queda como está: esa nunca ha contado.
 */
export function conVentaCerrada<T extends Tarifa>(tarifas: readonly T[], abierta: boolean | null | undefined): (T & { ventaCerrada?: boolean })[] {
  return tarifas.map((t) => (t.activo !== false && ventaCerrada(t, abierta) ? { ...t, activo: false, ventaCerrada: true } : t));
}

/** Lo que se dice al guardar o poner a la venta un combinado con la venta cerrada: nunca «a la venta». */
export const avisoVentaCerrada = (nombre: string) => `"${nombre}" guardada. La venta de bonos combinados está cerrada: no sale en la Caja ni en la web`;
