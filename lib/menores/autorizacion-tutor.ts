// ROOM 58 · Menores con autorización DECLARADA de madre, padre o tutor. Puro: se prueba con `node --test`.
//
// ⚠️ NADA de esto está validado por la asesoría jurídica. Los dos umbrales son los que la nota aportada cita
// (art. 7 LOPDGDD: consentimiento propio desde los 14; art. 8 RGPD) y la mayoría de edad civil (18), pero qué exige cada
// tramo para ESTE tratamiento (contrato de servicios, datos de salud, comunicaciones) es una decisión pendiente. El código
// solo ofrece un mecanismo opt-in y deja constancia de lo que el estudio DECLARA: no verifica identidad, edad ni representación.
import { edadEnFecha, EDAD_MINIMA_CONSENTIMIENTO_SALUD } from '../datos-salud/edad.ts';

/** Mismo umbral que ya usa el consentimiento de salud (lib/datos-salud/edad.ts): un solo sitio donde cambiarlo si el dictamen lo cambia. */
export const UMBRAL_CONSENTIMIENTO_PROPIO = EDAD_MINIMA_CONSENTIMIENTO_SALUD;
export const EDAD_MAYORIA = 18;

export type TramoEdad = 'MENOR_DE_14' | 'DE_14_A_17' | 'MAYOR_DE_EDAD' | 'SIN_FECHA';
export const VINCULOS_TUTOR = ['MADRE', 'PADRE', 'TUTOR_LEGAL'] as const;
export type VinculoTutor = (typeof VINCULOS_TUTOR)[number];
export const CLAVE_AUTORIZACION_TUTOR = '__autorizacion_tutor';
export const MENSAJE_FALTA_AUTORIZACION = 'Este estudio solo admite menores de 18 años con la autorización de su madre, padre o tutor: indica su nombre y vínculo.';
export const MENSAJE_AUTORIZACION_NO_DISPONIBLE = 'Este estudio solo admite menores de 18 años con la autorización de su madre, padre o tutor: ponte en contacto con el estudio para que te den de alta.';

export function tramoDeEdad(fechaNacimiento: unknown, hoy: Date | string): TramoEdad {
  const edad = edadEnFecha(fechaNacimiento, hoy);
  if (edad === null) return 'SIN_FECHA';
  if (edad < UMBRAL_CONSENTIMIENTO_PROPIO) return 'MENOR_DE_14';
  if (edad < EDAD_MAYORIA) return 'DE_14_A_17';
  return 'MAYOR_DE_EDAD';
}

export interface AutorizacionTutor { nombre: string; vinculo: VinculoTutor }

export function autorizacionValida(a: unknown): AutorizacionTutor | null {
  if (!a || typeof a !== 'object') return null;
  const { nombre, vinculo } = a as { nombre?: unknown; vinculo?: unknown };
  const n = typeof nombre === 'string' ? nombre.trim().replace(/\s+/g, ' ') : '';
  if (n.length < 3 || n.length > 120) return null;
  if (typeof vinculo !== 'string' || !(VINCULOS_TUTOR as readonly string[]).includes(vinculo)) return null;
  return { nombre: n, vinculo: vinculo as VinculoTutor };
}

export type DecisionMenor =
  | { ok: true; guardar: null }
  | { ok: true; guardar: { nombre: string; vinculo: VinculoTutor; tramo: TramoEdad; declaradaEn: string } }
  | { ok: false; codigo: 'AUTORIZACION_TUTOR_REQUERIDA' };

/**
 * Solo actúa con el control activo y una fecha que indica menor de 18. Sin fecha no se afirma nada (como el resto de la
 * política: es un filtro por lo declarado, no una verificación). Con `bloquearMenores` activo manda el bloqueo, antes.
 */
export function decidirAltaDeMenor(
  p: { exigirAutorizacionTutor: boolean },
  fechaNacimiento: unknown, autorizacion: unknown, hoy: Date | string,
): DecisionMenor {
  if (!p.exigirAutorizacionTutor) return { ok: true, guardar: null };
  const tramo = tramoDeEdad(fechaNacimiento, hoy);
  if (tramo !== 'MENOR_DE_14' && tramo !== 'DE_14_A_17') return { ok: true, guardar: null };
  const a = autorizacionValida(autorizacion);
  if (!a) return { ok: false, codigo: 'AUTORIZACION_TUTOR_REQUERIDA' };
  return { ok: true, guardar: { ...a, tramo, declaradaEn: new Date(typeof hoy === 'string' ? hoy : hoy.getTime()).toISOString() } };
}
