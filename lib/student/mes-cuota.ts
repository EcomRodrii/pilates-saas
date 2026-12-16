// «Este mes» de una cuota con máximo mensual (migr 20261204231502): cuántas clases le cuentan de las que incluye. Puro y
// sin `@/` (lo prueba `node --test`); lo usa `/api/public/mis-bonos` con las reservas que lee de la base.
//
// ⚠️ La MISMA cuenta que el tope de verdad (`calcular_excede_limite_mensual`), para que la pantalla no diga «te quedan
// dos» cuando el servidor ya no la deja reservar:
//   · el mes es el NATURAL en hora del estudio (del día 1 al último), nunca el de UTC;
//   · cuentan CONFIRMADA, ASISTIDA, NO_ASISTIO (quien falta sin avisar ha usado esa clase) y la cancelada fuera de plazo
//     si su tarifa lo dice (`usaLaClase`), de clases no canceladas;
//   · solo de los tipos que cubre el plan (vacío = todos).
// A diferencia de la semana, NO hay «pagadas con recuperación»: una recuperación no paga lo que pasa del máximo mensual.

import { lasQueUsanClase } from '../recuperaciones/derecho-semanal.ts';

/** Los días 1 del mes de `hoy` y del siguiente (YYYY-MM-DD, día del estudio): [primero, siguiente). */
export function limitesDelMes(hoy: string): { primero: string; siguiente: string } {
  const [a, m] = hoy.split('-').map(Number);
  const dia1 = (anio: number, mes: number) => new Date(Date.UTC(anio, mes, 1)).toISOString().slice(0, 10);
  return { primero: dia1(a, m - 1), siguiente: dia1(a, m) };
}

export interface ReservaMes { estado: string; gastaClase?: boolean | null; sesionId?: string | null; inicio: string; tipoClaseId: string | null; claseCancelada: boolean | null }

export interface MesCuota { limite: number; cuentan: number; desde: string; hasta: string }

/** `ventana`: [desde, hasta) como instantes ISO (el inicio del día 1 del estudio, que lleva su propio desfase horario). */
export function contarMes(
  reservas: readonly ReservaMes[],
  plan: { limiteMensual: number | null; tiposClaseIds: readonly string[] },
  ventana: { desde: string; hasta: string },
): MesCuota | null {
  if (!(plan.limiteMensual && plan.limiteMensual > 0)) return null;
  const desde = Date.parse(ventana.desde);
  const hasta = Date.parse(ventana.hasta);
  const cuentan = lasQueUsanClase(reservas, (r) => ({ estado: r.estado, gasta: r.gastaClase, sesionId: r.sesionId })).filter((r) => {
    if (r.claseCancelada === true) return false;
    const t = Date.parse(r.inicio);
    if (!(t >= desde && t < hasta)) return false;
    return plan.tiposClaseIds.length === 0 || !r.tipoClaseId || plan.tiposClaseIds.includes(r.tipoClaseId);
  }).length;
  return { limite: plan.limiteMensual, cuentan, desde: ventana.desde, hasta: ventana.hasta };
}

/** «3 de 4»; si se pasa (el estudio la apuntó a mano), la cifra entera: «5 clases · tu cuota incluye 4». */
export function textoMes(m: Pick<MesCuota, 'limite' | 'cuentan'>): string {
  return m.cuentan > m.limite ? `${m.cuentan} clases · tu cuota incluye ${m.limite}` : `${m.cuentan} de ${m.limite}`;
}

/** Debajo de «Este mes 3 de 4»: lo que le queda hasta fin de mes. Con el máximo ya lleno, se dice, y que no cuenta una recuperación. */
export function textoQuedaMes(m: Pick<MesCuota, 'limite' | 'cuentan'>): string {
  const quedan = m.limite - m.cuentan;
  if (quedan <= 0) return 'Ya tienes todas las de este mes. Una recuperación no vale para pasarte del máximo.';
  return quedan === 1 ? 'Te queda 1 clase hasta fin de mes.' : `Te quedan ${quedan} clases hasta fin de mes.`;
}
