import type { Clase, EstadoReserva } from './tipos.ts';
import { yaTermino } from './estado-clase.ts';

// Una sola respuesta a «¿tiene su plaza en esta clase?» para toda la app de la alumna.
//
// El estudio pasa lista desde una hora ANTES de empezar, así que «asistida» no quiere decir que la clase haya acabado:
// solo que ya se sabe que vino. Cada pantalla miraba únicamente `confirmada`, y en cuanto recepción pulsaba «Vino» la
// clase desaparecía de Inicio, de Próximas y del widget, y el horario se la volvía a ofrecer como si no fuera suya. La
// reserva seguía viva; la que se equivocaba era la app.

/** Confirmada, o confirmada a la que ya le han pasado lista. Ocupa plaza en la clase, como en `OCUPA_PLAZA` (mapeo.ts). */
export function tienePlaza(estado: EstadoReserva): boolean {
  return estado === 'confirmada' || estado === 'asistida';
}

/**
 * Su plaza en una clase que aún no ha terminado (por venir o dándose). Al terminar, pasa al historial.
 *
 * Sin reloj todavía (`ahoraMs` null, antes de hidratar) solo cuentan las confirmadas desde hoy: la de esta mañana a la
 * que ya vino no puede asomar un instante como «tu próxima clase».
 */
export function plazaPorDelante(
  estado: EstadoReserva, c: Pick<Clase, 'fecha' | 'fin'>, hoy: string, ahoraMs: number | null,
): boolean {
  if (!tienePlaza(estado) || c.fecha < hoy) return false;
  return ahoraMs === null ? estado === 'confirmada' : !yaTermino(c, ahoraMs);
}
