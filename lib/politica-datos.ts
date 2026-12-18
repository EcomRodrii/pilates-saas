// ─────────────────────────────────────────────────────────────────────────────
// Política de datos de clientas, OPT-IN POR ESTUDIO (ROOM 58, 18-dic-2026).
// Por defecto (todo false) el comportamiento es el de siempre. Puro: se prueba con node --test.
// ─────────────────────────────────────────────────────────────────────────────
import { edadEnFecha } from './datos-salud/edad.ts';

export interface PoliticaDatos {
  bloquearMenores: boolean;
  saludDesactivada: boolean;
  iaDesactivada: boolean;
  /** Remesa SEPA: solo con evidencia VIGENTE del mandato firmado. */
  exigirEvidenciaMandato: boolean;
}

export const POLITICA_POR_DEFECTO: PoliticaDatos = { bloquearMenores: false, saludDesactivada: false, iaDesactivada: false, exigirEvidenciaMandato: false };
/** Si no se puede leer el ajuste: IA y salud se cierran (lo peor es un texto de serie); menores no corta altas. */
export const POLITICA_SI_FALLA_LA_LECTURA: PoliticaDatos = { bloquearMenores: false, saludDesactivada: true, iaDesactivada: true, exigirEvidenciaMandato: true };

export const EDAD_MINIMA_ALTA = 18;
export const COLUMNAS_POLITICA = 'politica_bloquear_menores, politica_salud_desactivada, politica_ia_desactivada, politica_exigir_evidencia_mandato';

export const MENSAJE_IA_DESACTIVADA = 'Este estudio ha desactivado la IA con datos de sus clientas.';
export const MENSAJE_SALUD_DESACTIVADA = 'Este estudio ha desactivado los datos de salud.';
export const MENSAJE_MENOR = 'Este estudio no admite altas de menores de 18 años.';

export function politicaDeFila(r: Record<string, unknown> | null | undefined): PoliticaDatos {
  if (!r) return POLITICA_POR_DEFECTO;
  return {
    bloquearMenores: r.politica_bloquear_menores === true,
    saludDesactivada: r.politica_salud_desactivada === true,
    iaDesactivada: r.politica_ia_desactivada === true,
    exigirEvidenciaMandato: r.politica_exigir_evidencia_mandato === true,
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

/**
 * Comprobación de EDAD DECLARADA (no verifica identidad ni pide documento). Dato mínimo: o bien una fecha de
 * nacimiento válida, o bien la declaración «tengo 18 años o más» (un sí/no que no se guarda).
 *  · fecha válida y < 18, o declaración explícita en contra → MENOR
 *  · fecha válida ≥ 18, o `mayorDeEdad === true`           → OK
 *  · sin fecha válida ni declaración                         → EDAD_NO_DECLARADA (solo si se exige declaración)
 * Con `exigirDeclaracion` false (hoy: las pantallas aún no la envían) una fecha ausente o inválida SIGUE entrando:
 * es un filtro parcial, no un bloqueo completo.
 */
export const DECLARACION_EDAD_EN_PANTALLAS = false;

export type ResultadoEdadAlta = 'OK' | 'MENOR' | 'EDAD_NO_DECLARADA';

export function comprobarEdadAlta(
  p: PoliticaDatos,
  d: { fechaNacimiento?: unknown; mayorDeEdad?: unknown },
  hoy: Date | string,
  exigirDeclaracion: boolean = DECLARACION_EDAD_EN_PANTALLAS,
): ResultadoEdadAlta {
  if (!p.bloquearMenores) return 'OK';
  const edad = edadEnFecha(d.fechaNacimiento, hoy);
  if (edad !== null) return edad < EDAD_MINIMA_ALTA ? 'MENOR' : 'OK';
  if (d.mayorDeEdad === false) return 'MENOR';
  if (d.mayorDeEdad === true) return 'OK';
  return exigirDeclaracion ? 'EDAD_NO_DECLARADA' : 'OK';
}

export const MENSAJE_EDAD_NO_DECLARADA = 'Para darte de alta confirma que tienes 18 años o más.';
