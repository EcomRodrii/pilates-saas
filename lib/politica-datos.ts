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
  /** Alta mínima: solo nombre y correo (sin apellidos en el panel ni teléfono en el checkout de invitada). */
  altaMinima: boolean;
  /** Menores de 18 solo con autorización DECLARADA de madre, padre o tutor (lib/menores/autorizacion-tutor.ts). */
  exigirAutorizacionTutor: boolean;
}

export const POLITICA_POR_DEFECTO: PoliticaDatos = { bloquearMenores: false, saludDesactivada: false, iaDesactivada: false, exigirEvidenciaMandato: false, altaMinima: false, exigirAutorizacionTutor: false };
/** Si no se puede leer el ajuste: IA y salud se cierran (lo peor es un texto de serie); menores no corta altas. */
export const POLITICA_SI_FALLA_LA_LECTURA: PoliticaDatos = { bloquearMenores: false, saludDesactivada: true, iaDesactivada: true, exigirEvidenciaMandato: true, altaMinima: false, exigirAutorizacionTutor: false };

export const EDAD_MINIMA_ALTA = 18;
export const COLUMNAS_POLITICA = 'politica_bloquear_menores, politica_salud_desactivada, politica_ia_desactivada, politica_exigir_evidencia_mandato, politica_alta_minima, politica_autorizacion_tutor';

export const MENSAJE_IA_DESACTIVADA = 'Este estudio ha desactivado la IA con datos de sus clientes.';
export const MENSAJE_SALUD_DESACTIVADA = 'Este estudio ha desactivado los datos de salud.';
export const MENSAJE_MENOR = 'Este estudio no admite altas de menores de 18 años.';

export function politicaDeFila(r: Record<string, unknown> | null | undefined): PoliticaDatos {
  if (!r) return POLITICA_POR_DEFECTO;
  return {
    bloquearMenores: r.politica_bloquear_menores === true,
    saludDesactivada: r.politica_salud_desactivada === true,
    iaDesactivada: r.politica_ia_desactivada === true,
    exigirEvidenciaMandato: r.politica_exigir_evidencia_mandato === true,
    altaMinima: r.politica_alta_minima === true,
    exigirAutorizacionTutor: r.politica_autorizacion_tutor === true,
  };
}

/**
 * Datos de contacto que pide cada flujo de alta. Sin `altaMinima` es lo de siempre (panel: nombre + apellidos;
 * checkout de invitada: nombre + correo + teléfono). Con ella, SOLO nombre y correo. Lo que pide la facturación no
 * cambia: el NIF y el domicilio fiscal se piden donde se pide factura nominal, no en estos formularios.
 */
export function camposObligatoriosAlta(p: Pick<PoliticaDatos, 'altaMinima'>, flujo: 'panel' | 'checkoutInvitada'): string[] {
  const base = ['nombre'];
  if (flujo === 'checkoutInvitada') base.push('email');
  if (p.altaMinima) return base;
  return flujo === 'panel' ? [...base, 'apellidos'] : [...base, 'telefono'];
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

/**
 * La política no se ha podido leer y el pago podría dar de alta a alguien que el estudio no admite: solo se sigue si
 * consta que es adulta (por su fecha, o por su declaración cuando no hay fecha). Quien ya tiene ficha no pasa por aquí.
 */
export function altaSinPoderDecidir(
  p: PoliticaDatos, d: { fechaNacimiento?: unknown; mayorDeEdad?: unknown }, hoy: Date | string,
): boolean {
  if (p !== POLITICA_SI_FALLA_LA_LECTURA) return false;
  const edad = edadEnFecha(d.fechaNacimiento, hoy);
  return edad !== null ? edad < EDAD_MINIMA_ALTA : d.mayorDeEdad !== true;
}

export const MENSAJE_POLITICA_NO_DISPONIBLE = 'Ahora mismo no podemos completar este pago. Vuelve a intentarlo en unos minutos.';

export const MENSAJE_EDAD_NO_DECLARADA = 'Para darte de alta confirma que tienes 18 años o más.';
