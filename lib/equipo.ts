// ─────────────────────────────────────────────────────────────────────────────
// Quién de tu equipo IMPARTE clases.
//
// `instructores` es la tabla del STAFF completo, no solo de las instructoras:
// una recepcionista es una fila más, distinguida por `rol`. Toda la UI la
// trataba como "instructora", así que recepción salía en los desplegables de
// asignar clase, en el diagnóstico de "quién no tiene disponibilidad" y —lo
// peor— en el listado público de profesorado del portal y de reservar.
//
// La propietaria SÍ cuenta: en la mayoría de estudios pequeños da clases.
// Módulo puro y sin 'use client': lo usan también el portal (server component)
// y las rutas de API.
// ─────────────────────────────────────────────────────────────────────────────

/** Lo mínimo para decidir. `rol` ausente = INSTRUCTOR (es el default de la BD). */
export interface MiembroDeEquipo {
  rol?: string | null;
  activo?: boolean | null;
  /** `false` = tiene ficha (quizá usuario) pero no da clases. Ausente = sí da. */
  daClases?: boolean | null;
}

/** ¿Esta persona puede dar una clase? Ni recepción ni quien está marcado como que no da clases. */
export function imparteClases(m: MiembroDeEquipo): boolean {
  return m.daClases !== false && (m.rol ?? 'INSTRUCTOR') !== 'RECEPCION';
}

/**
 * Las asignables a una clase o cita: en plantilla (activas) y que impartan.
 * Es el filtro que faltaba en los desplegables — filtraban solo por `activo`.
 */
export function queImparten<T extends MiembroDeEquipo>(equipo: T[]): T[] {
  return equipo.filter(i => i.activo !== false && imparteClases(i));
}

/**
 * Las opciones de un desplegable de una clase o cita que ya puede tener a alguien: quien está
 * puesto no desaparece aunque ya no dé clases, o el selector enseñaría a otra persona.
 */
export function paraAsignar<T extends MiembroDeEquipo & { id: string }>(equipo: T[], actualId?: string | null): T[] {
  const asignables = queImparten(equipo);
  const actual = equipo.find(i => i.id === actualId);
  return actual && !asignables.includes(actual) ? [actual, ...asignables] : asignables;
}
