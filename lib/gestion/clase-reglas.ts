// Textos de Tentare Manager al crear o mover una clase puntual. Puro, sin I/O ni alias `@/`: lo prueba `node --test`.

/**
 * Qué ha chocado, según la restricción que devuelve Postgres (23P01): la de la instructora (0048) o la de la sala
 * (0074). Habla al EQUIPO («esa instructora»), no a la instructora que crea la suya.
 */
export function mensajeSolapeEquipo(detalle: string): string {
  if (detalle.includes('sesiones_instructor_sin_solape')) return 'Esa instructora ya tiene una clase a esa hora. Elige otro hueco u otra instructora.';
  if (detalle.includes('sesiones_sala_sin_solape')) return 'La sala está ocupada a esa hora. Elige otra sala u otra hora.';
  return 'Esa hora choca con otra clase. Elige otro hueco.';
}
