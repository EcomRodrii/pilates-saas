// Ranking de constancia: semanas del mes con al menos una clase. Ir más veces en una semana no suma. Puro, sin `@/`.
import { lunesDe } from './ritmo.ts';

export const MINIMO_PARTICIPANTES = 8;
export const PUESTOS_VISIBLES = 20;

export const semanasDe = (dias: readonly string[], mes: string): number =>
  new Set(dias.filter((d) => d.startsWith(mes)).map(lunesDe)).size;

/** Cuántas personas llegaron a la meta en un mes (`dias`: los días con clase de cada una). */
export const completaron = (dias: ReadonlyMap<string, readonly string[]>, mes: string, meta: number): number =>
  [...dias.values()].filter((d) => semanasDe(d, mes) >= meta).length;

/** Por debajo, la cifra agregada señalaría a personas concretas: no se dice. */
export const MINIMO_AGREGADO = 5;

/** Puestos con empates compartidos (1, 1, 3). Sin ninguna semana no se sale, salvo una misma. */
export function clasificar<T extends { id: string; semanas: number }>(filas: readonly T[], yo: string): (T & { puesto: number })[] {
  const orden = [...filas].sort((a, b) => b.semanas - a.semanas);
  const conPuesto = orden.map((f) => ({ ...f, puesto: orden.findIndex((o) => o.semanas === f.semanas) + 1 }));
  // Por puesto y no por posición: el corte no parte un empate.
  return conPuesto.filter((f) => f.id === yo || (f.semanas > 0 && f.puesto <= PUESTOS_VISIBLES));
}

/** `false` solo si la fecha de nacimiento dice que es menor; sin fecha manda lo que ella declara. */
export function puedeSerMayor(nacimiento: string | null, hoy: string): boolean {
  if (!nacimiento) return true;
  return `${Number(nacimiento.slice(0, 4)) + 18}${nacimiento.slice(4, 10)}` <= hoy;
}
