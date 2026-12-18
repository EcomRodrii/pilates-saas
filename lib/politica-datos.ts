// ─────────────────────────────────────────────────────────────────────────────
// Política de plataforma sobre datos de clientas (ROOM 58, 18-dic-2026).
//
// Mientras no exista un acuerdo de encargo (art. 28 RGPD) firmado y acreditado
// con cada estudio, y subencargados revisados, Tentare NO usa IA con datos de
// clientas ni recoge datos de salud, y no da de alta a menores.
//
// Son constantes de código A PROPÓSITO (no variables de entorno ni ajustes del
// estudio): reactivar es una decisión legal que debe pasar por revisión y
// dejar rastro en git. Puro, para probarlo con node --test.
// ─────────────────────────────────────────────────────────────────────────────
import { edadEnFecha } from './datos-salud/edad.ts';

/** IA (manual o automática) que reciba datos de clientas. */
export const IA_DATOS_CLIENTAS_ACTIVA = false;
/** Captura de datos de salud (consentimiento, valoración inicial, fichas). */
export const SALUD_ACTIVA = false;
/** Edad mínima para el alta de una clienta (mayoría de edad). */
export const EDAD_MINIMA_ALTA = 18;

export const MENSAJE_IA_DESACTIVADA =
  'La IA con datos de clientas está desactivada en Tentare hasta formalizar el acuerdo de encargo de datos.';
export const MENSAJE_SALUD_DESACTIVADA =
  'Los datos de salud están desactivados en Tentare hasta formalizar el acuerdo de encargo de datos.';
export const MENSAJE_MENOR =
  'No se puede dar de alta a menores de 18 años.';

/**
 * ¿Es menor para el alta? Solo `true` si la fecha es válida y la edad < 18.
 * Sin fecha no se puede saber: lo decide quien llama (declaración de edad).
 */
export function esMenorParaAlta(fechaNacimiento: unknown, hoy: Date | string): boolean {
  const edad = edadEnFecha(fechaNacimiento, hoy);
  return edad !== null && edad < EDAD_MINIMA_ALTA;
}
