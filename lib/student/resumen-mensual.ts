// El resumen del mes. Puro, sin `@/`.
import { lunesDe } from './ritmo.ts';
import { XP_POR_CLASE } from './nivel.ts';

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

export interface Resumen { mes: string; total: number; semanas: number; claseFavorita: string | null; diaFavorito: string | null; xp: number }

export const mesAnterior = (hoy: string): string => {
  const [a, m] = hoy.split('-').map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`;
};

/** El que más se repite; a igualdad, el primero por orden alfabético. */
const favorito = (v: string[]): string | null => {
  const n = new Map<string, number>();
  for (const x of v) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
};

export function resumenDe(clases: readonly { dia: string; clase: string }[], mes: string): Resumen {
  const suyas = clases.filter((c) => c.dia.startsWith(mes));
  return {
    mes,
    total: suyas.length,
    semanas: new Set(suyas.map((c) => lunesDe(c.dia))).size,
    claseFavorita: favorito(suyas.map((c) => c.clase)),
    diaFavorito: favorito(suyas.map((c) => DIAS[new Date(`${c.dia}T12:00:00Z`).getUTCDay()])),
    xp: suyas.length * XP_POR_CLASE,
  };
}
