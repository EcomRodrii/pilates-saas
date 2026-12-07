// Atajos para crear un tipo de clase sin empezar de cero (1-dic-2026): una plantilla rellena lo que casi nunca
// cambia (nombre, duración, nivel, color) y deja TODO lo demás como está: las reglas de reserva y de cancelación,
// las plazas y las imágenes nunca vienen de una plantilla, porque son decisiones de cada estudio.

import type { TipoClase } from '../types.ts';
import type { ClaseForm } from './tipo-clase-form.ts';

export interface PlantillaTipoClase {
  id: string;
  nombre: string;
  duracionMinutos: number;
  nivel: TipoClase['nivel'];
  color: string;
}

/**
 * Los colores que se ofrecen de un toque. Los cuatro primeros son los que ya usan los estudios reales (pasteles que
 * se leen con texto oscuro en la agenda); el resto, los mismos en otro tono. Cualquier otro color sigue cabiendo.
 */
export const PALETA_CLASES = [
  '#F7A6C4', '#7FB2E5', '#8FC98A', '#E8B45C', '#B9A7E8',
  '#F2A488', '#7FCFCB', '#D9C29E', '#E88BA0', '#C9CED6',
] as const;

export const PLANTILLAS_TIPO_CLASE: readonly PlantillaTipoClase[] = [
  { id: 'reformer', nombre: 'Reformer', duracionMinutos: 50, nivel: 'TODOS', color: PALETA_CLASES[0] },
  { id: 'mat', nombre: 'Mat', duracionMinutos: 50, nivel: 'TODOS', color: PALETA_CLASES[1] },
  { id: 'barre', nombre: 'Barre', duracionMinutos: 50, nivel: 'TODOS', color: PALETA_CLASES[4] },
  { id: 'yoga', nombre: 'Yoga', duracionMinutos: 60, nivel: 'TODOS', color: PALETA_CLASES[2] },
  { id: 'suave', nombre: 'Pilates suave', duracionMinutos: 50, nivel: 'PRINCIPIANTE', color: PALETA_CLASES[6] },
  { id: 'prueba', nombre: 'Clase de prueba', duracionMinutos: 45, nivel: 'PRINCIPIANTE', color: PALETA_CLASES[3] },
];

/** Rellena nombre, duración, nivel y color; el resto del formulario se queda como está. */
export function aplicarPlantilla(form: ClaseForm, p: PlantillaTipoClase): ClaseForm {
  return { ...form, nombre: p.nombre, duracionMinutos: String(p.duracionMinutos), nivel: p.nivel, color: p.color };
}

const minusculas = (c: string) => c.trim().toLowerCase();

/** Cuántas clases del estudio ya usan este color (sin distinguir mayúsculas). */
export function usosDeColor(color: string, enUso: readonly string[]): number {
  const c = minusculas(color);
  return enUso.filter(x => minusculas(x) === c).length;
}

export const esColorHex = (v: string): boolean => /^#[0-9a-f]{6}$/i.test(v.trim());
