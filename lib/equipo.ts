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

/**
 * Añade a la lista quien se acaba de crear, sin repetirlo. El alta y el aviso en tiempo real de la base
 * de datos escriben la misma lista, y el aviso suele llegar antes que la respuesta del alta (que todavía
 * manda un correo): añadiendo a ciegas, la misma persona salía dos veces en los desplegables hasta
 * recargar. Si ya está, gana la fila que vino de la base de datos.
 */
export function anadirSiFalta<T extends { id: string }>(lista: T[], ficha: T): T[] {
  return lista.some(x => x.id === ficha.id) ? lista : [...lista, ficha];
}

/**
 * La ficha que ya tiene ese correo en el estudio. El correo es único por estudio, también entre quienes
 * están de baja: dar de alta otra vez no crea una segunda ficha, se reactiva la que hay.
 */
export function fichaConEseCorreo<T extends { email?: string | null }>(equipo: T[], correo: string | null | undefined): T | null {
  const buscado = (correo ?? '').trim().toLowerCase();
  if (!buscado) return null;
  return equipo.find(m => (m.email ?? '').trim().toLowerCase() === buscado) ?? null;
}

/**
 * El nombre en un desplegable, con algo que distinga a quien se llama igual. Dos fichas activas de la misma persona (una sin
 * correo, creada mientras la otra estaba de baja) salían idénticas y se elegía a ciegas. Solo para pantallas del equipo:
 * enseña el correo o el teléfono. Quien no comparte nombre sale como siempre.
 */
export function nombreEnLista<T extends { id: string; nombre: string; email?: string | null; telefono?: string | null }>(m: T, equipo: readonly T[]): string {
  const igual = (n: string) => n.trim().replace(/\s+/g, ' ').toLocaleLowerCase('es');
  const tocayos = equipo.filter(x => igual(x.nombre) === igual(m.nombre));
  if (tocayos.length < 2) return m.nombre;
  const senas = (x: T) => x.email?.trim() || x.telefono?.trim() || 'sin correo';
  const mismas = tocayos.filter(x => senas(x) === senas(m));
  return `${m.nombre} · ${senas(m)}${mismas.length > 1 ? ` (${mismas.findIndex(x => x.id === m.id) + 1})` : ''}`;
}
