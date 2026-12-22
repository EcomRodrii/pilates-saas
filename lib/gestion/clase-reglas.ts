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

export interface ResumenCancelacion {
  reservasCanceladas: number; porCorreo: number; sinCorreo: number; correoFallido: number; bonosSinDevolver: number;
}

/**
 * Lo que se dice tras cancelar una clase: lo que el servidor contesta que salió, nunca lo que se pidió. Lo que quede por
 * arreglar (bono sin devolver, correo que no salió) va primero y como error; la confirmación, después.
 */
export function textoTrasCancelar(r: ResumenCancelacion): { texto: string; error: boolean } {
  const pendiente: string[] = [];
  if (r.bonosSinDevolver > 0) {
    pendiente.push(r.bonosSinDevolver === 1
      ? 'No hemos podido devolver la sesión al bono de una clienta: revísalo en el panel.'
      : `No hemos podido devolver la sesión al bono de ${r.bonosSinDevolver} clientas: revísalo en el panel.`);
  }
  if (r.correoFallido > 0) {
    pendiente.push(r.correoFallido === 1
      ? 'A 1 clienta no le ha llegado el correo: avísala.'
      : `A ${r.correoFallido} clientas no les ha llegado el correo: avísalas.`);
  }
  if (pendiente.length > 0) return { texto: `${pendiente.join(' ')} La clase sí está cancelada.`, error: true };
  if (r.reservasCanceladas === 0) return { texto: 'Clase cancelada · nadie tenía reserva.', error: false };
  const reservas = r.reservasCanceladas === 1 ? '1 reserva cancelada' : `${r.reservasCanceladas} reservas canceladas`;
  const canales = [
    r.porCorreo > 0 ? `${r.porCorreo} por correo` : '',
    r.sinCorreo > 0 ? `${r.sinCorreo} sin correo` : '',
  ].filter(Boolean);
  return { texto: `Clase cancelada · ${reservas}${canales.length ? ` · avisos: ${canales.join(', ')}` : ''}`, error: false };
}
