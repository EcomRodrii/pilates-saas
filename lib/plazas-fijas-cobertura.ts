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

/**
 * `null` si no hay nada que contar. Solo habla de lo que sobra cuando de verdad
 * sobra: sin clases fuera de fechas, una sola cifra.
 */
export function fraseCobertura(c: Cobertura, vigenciaHasta: string | null, fechaCorta: (iso: string) => string): string | null {
  if (c.enCalendario === 0) return null;
  if (c.fuera === 0 || !vigenciaHasta) return `${clases(c.enCalendario)} en el calendario, todas dentro de sus fechas.`;
  return `${clases(c.cubiertas)} cubiertas hasta el ${fechaCorta(vigenciaHasta)}. `
    + `${c.fuera === 1 ? 'La 1 siguiente del calendario queda fuera' : `Las ${c.fuera} siguientes del calendario quedan fuera`}: renueva la cuota para seguir.`;
}
