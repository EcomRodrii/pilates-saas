// «Asignar plan» de cortesía: se le da el plan sin cobrarlo (ni recibo ni matrícula).
// El motivo es obligatorio: es lo único que distingue un regalo de un cobro olvidado
// cuando alguien repasa la caja, y queda en el historial de la clienta.

export const MOTIVO_CORTESIA_MIN = 3;
export const MOTIVO_CORTESIA_MAX = 200;

export function validarMotivoCortesia(motivo: unknown): { ok: true; motivo: string } | { ok: false; error: string } {
  const texto = typeof motivo === 'string' ? motivo.trim().replace(/\s+/g, ' ') : '';
  if (texto.length < MOTIVO_CORTESIA_MIN || texto.length > MOTIVO_CORTESIA_MAX) {
    return { ok: false, error: `Escribe por qué se lo das sin cobrar (entre ${MOTIVO_CORTESIA_MIN} y ${MOTIVO_CORTESIA_MAX} caracteres).` };
  }
  return { ok: true, motivo: texto };
}
