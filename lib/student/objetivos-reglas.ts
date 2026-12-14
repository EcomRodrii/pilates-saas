// Objetivos personales: reglas puras (sin `@/`, para el runner de tests).
import { lunesDe } from './ritmo.ts';

export type Periodo = 'semana' | 'mes';
export const MAX_OBJETIVOS = 3;
export const TOPE: Record<Periodo, number> = { semana: 6, mes: 31 };

export interface Objetivo { hueco: number; periodo: Periodo; meta: number; pausado: boolean; hechas: number }

export const metaValida = (periodo: unknown, meta: unknown): boolean =>
  (periodo === 'semana' || periodo === 'mes') && Number.isInteger(meta) && (meta as number) >= 1 && (meta as number) <= TOPE[periodo];

/** Primer día (ISO) del periodo en curso. */
export const inicioDe = (periodo: Periodo, hoy: string): string => (periodo === 'semana' ? lunesDe(hoy) : `${hoy.slice(0, 7)}-01`);

/** `dias`: el día (ISO, hora del estudio) de cada clase ASISTIDA, una entrada por clase. */
export const hechasEn = (periodo: Periodo, dias: readonly string[], hoy: string): number =>
  dias.filter((d) => d >= inicioDe(periodo, hoy) && d <= hoy).length;

export const primerHuecoLibre = (ocupados: readonly number[]): number | null =>
  [1, 2, 3].find((h) => !ocupados.includes(h)) ?? null;
