// Qué cubre una clase fija: cuántas de las clases que HAY en el calendario caen
// dentro de sus fechas (`vigenciaHasta` = lo que dura la cuota) y cuántas quedan
// fuera. Una sola frase, con las mismas palabras en la app de la alumna y en la
// ficha del estudio: antes cada pantalla contaba otra cosa sin decir qué.
// Puro, con imports relativos y `.ts` (lo prueba `node --test`).

export interface Cobertura { enCalendario: number; cubiertas: number; fuera: number }

/** `fechas`: día (YYYY-MM-DD) de cada clase futura, no cancelada, de ese horario. */
export function coberturaPlazaFija(fechas: string[], vigenciaHasta: string | null): Cobertura {
  const unicas = [...new Set(fechas)];
  const fuera = vigenciaHasta ? unicas.filter((f) => f > vigenciaHasta).length : 0;
  return { enCalendario: unicas.length, cubiertas: unicas.length - fuera, fuera };
}

const clases = (n: number) => (n === 1 ? '1 clase' : `${n} clases`);

/** Día de la semana (0 = domingo) de un YYYY-MM-DD, sin zonas horarias de por medio. */
export function diaSemanaDe(fecha: string): number {
  return new Date(`${fecha}T12:00:00Z`).getUTCDay();
}

/**
 * Las clases futuras que SON de esta clase fija: misma sala, misma hora, mismo día
 * de la semana y, si la fija es de un tipo, ese tipo. Mismo criterio que el panel
 * (`sesionEncajaEnPlaza`); sin el día ni el tipo, una fija de Reformer del viernes
 * sumaba el Yoga del lunes si coincidían sala y hora.
 */
export function fechasDeLaPlaza(
  plaza: { diaSemana: number; hora: string; salaId: string; tipoClaseId: string | null },
  sesiones: { fecha: string; hora: string; salaId: string; tipoClaseId: string; cancelada: boolean }[],
): string[] {
  return sesiones
    .filter((s) => !s.cancelada && s.salaId === plaza.salaId && s.hora === plaza.hora
      && diaSemanaDe(s.fecha) === plaza.diaSemana && (!plaza.tipoClaseId || s.tipoClaseId === plaza.tipoClaseId))
    .map((s) => s.fecha);
}

/**
 * Habla de las FECHAS de la clase fija, no de la cuota: la cuota (límite semanal,
 * suscripción) la decide otra lógica y aquí no se promete nada de ella.
 * `null` si no hay nada que contar.
 */
export function fraseCobertura(c: Cobertura, vigenciaHasta: string | null, fechaCorta: (iso: string) => string, para: 'alumna' | 'estudio' = 'alumna'): string | null {
  if (c.enCalendario === 0) return null;
  const suya = para === 'alumna' ? 'tu clase fija' : 'su clase fija';
  if (c.fuera === 0 || !vigenciaHasta) return `${clases(c.enCalendario)} en el calendario dentro de las fechas de ${suya}.`;
  const que = para === 'alumna' ? 'pregunta a tu estudio para ampliarla' : 'amplía sus fechas si debe seguir';
  return `${para === 'alumna' ? 'Tu' : 'Su'} clase fija llega hasta el ${fechaCorta(vigenciaHasta)}: ${clases(c.cubiertas)} del calendario. `
    + `${c.fuera === 1 ? 'La 1 siguiente no entra' : `Las ${c.fuera} siguientes no entran`} en ella: ${que}.`;
}
