// ─────────────────────────────────────────────────────────────────────────────
// Política de datos de clientas, OPT-IN POR ESTUDIO (ROOM 58, 18-dic-2026).
// Por defecto (todo false) el comportamiento es el de siempre. Puro: se prueba con node --test.
// ─────────────────────────────────────────────────────────────────────────────
import { edadEnFecha } from './datos-salud/edad.ts';

export interface PoliticaDatos {
  bloquearMenores: boolean;
  saludDesactivada: boolean;
  iaDesactivada: boolean;
}

export const POLITICA_POR_DEFECTO: PoliticaDatos = { bloquearMenores: false, saludDesactivada: false, iaDesactivada: false };
/** Si no se puede leer el ajuste: IA y salud se cierran (lo peor es un texto de serie); menores no corta altas. */
export const POLITICA_SI_FALLA_LA_LECTURA: PoliticaDatos = { bloquearMenores: false, saludDesactivada: true, iaDesactivada: true };

export const EDAD_MINIMA_ALTA = 18;
export const COLUMNAS_POLITICA = 'politica_bloquear_menores, politica_salud_desactivada, politica_ia_desactivada';

export const MENSAJE_IA_DESACTIVADA = 'Este estudio ha desactivado la IA con datos de sus clientas.';
export const MENSAJE_SALUD_DESACTIVADA = 'Este estudio ha desactivado los datos de salud.';
export const MENSAJE_MENOR = 'Este estudio no admite altas de menores de 18 años.';

export function politicaDeFila(r: Record<string, unknown> | null | undefined): PoliticaDatos {
  if (!r) return POLITICA_POR_DEFECTO;
  return {
    bloquearMenores: r.politica_bloquear_menores === true,
    saludDesactivada: r.politica_salud_desactivada === true,
    iaDesactivada: r.politica_ia_desactivada === true,
  };
}

/** Menor para el alta: solo con fecha válida y edad < 18. Sin fecha no se afirma nada (no es verificación de identidad). */
export function esMenorParaAlta(fechaNacimiento: unknown, hoy: Date | string): boolean {
  const edad = edadEnFecha(fechaNacimiento, hoy);
  return edad !== null && edad < EDAD_MINIMA_ALTA;
}

/** ¿Hay que rechazar esta alta? Solo si el estudio lo activó Y la fecha indica menor. */
export function altaBloqueadaPorMenor(p: PoliticaDatos, fechaNacimiento: unknown, hoy: Date | string): boolean {
  return p.bloquearMenores && esMenorParaAlta(fechaNacimiento, hoy);
}
