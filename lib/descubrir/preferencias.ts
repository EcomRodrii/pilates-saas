// Lo que «Descubrir» recuerda en este móvil. Nada sale de él: ni cuenta ni servidor.
import type { Disciplina } from './modelo.ts';

export interface Preferencias {
  /** Ya contestó (o saltó) las preguntas. */
  hecho: boolean;
  /** `estudio` = dijo «Ya voy a un estudio»: la app vuelve a abrir en la entrada. */
  modo: 'explorar' | 'estudio' | null;
  lugar: { nombre: string; provincia: string | null } | null;
  disciplinas: Disciplina[];
  favoritos: string[];
}

const CLAVE = 'tentare:descubrir';
export const SIN_PREFERENCIAS: Preferencias = { hecho: false, modo: null, lugar: null, disciplinas: [], favoritos: [] };

export function leerPreferencias(): Preferencias {
  try {
    const guardado = JSON.parse(localStorage.getItem(CLAVE) ?? 'null') as Partial<Preferencias> | null;
    return {
      ...SIN_PREFERENCIAS,
      ...guardado,
      disciplinas: Array.isArray(guardado?.disciplinas) ? guardado.disciplinas : [],
      favoritos: Array.isArray(guardado?.favoritos) ? guardado.favoritos : [],
    };
  } catch {
    return SIN_PREFERENCIAS;
  }
}

export function guardarPreferencias(cambios: Partial<Preferencias>): Preferencias {
  const nuevas = { ...leerPreferencias(), ...cambios };
  try { localStorage.setItem(CLAVE, JSON.stringify(nuevas)); } catch { /* modo privado */ }
  return nuevas;
}

export const conFavorito = (favoritos: readonly string[], slug: string): string[] =>
  favoritos.includes(slug) ? favoritos.filter((s) => s !== slug) : [...favoritos, slug];
