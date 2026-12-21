import type { Socio } from '../types.ts';

// Minimización (art. 5.1.c RGPD) de lo que sale hacia Inngest (EE. UU.), que guarda el valor devuelto por cada
// `step.run`. Los motores de automatizaciones, campañas y decisiones no leen estos campos: se vacían ANTES de
// devolver la ficha desde un paso, sin cambiar el tipo `Socio` (el NIF pasa a `null`, el resto se omite).
// Lo que sí leen (nombre, email, teléfono, fecha de nacimiento, ids de pago, `referidoPor`…) sigue ahí y solo
// queda protegido por el cifrado de extremo a extremo (INNGEST_ENCRYPTION_KEY).
// Un campo nuevo sensible de `Socio` NO se filtra solo: hay que añadirlo aquí.
export const CAMPOS_PRIVADOS_SOCIO = [
  'direccion', 'aceptacionContrato', 'consentimientoSalud', 'camposExtra',
  'avatar', 'fotoUrl', 'usuario', 'origenLead', 'objetivoClasesMes',
] as const satisfies readonly (keyof Socio)[];

export function minimizarSocio(s: Socio): Socio {
  const copia: Record<string, unknown> = { ...s };
  for (const k of CAMPOS_PRIVADOS_SOCIO) delete copia[k];
  copia.nif = null;
  return copia as unknown as Socio;
}

export function minimizarSocios(socios: readonly Socio[]): Socio[] {
  return socios.map(minimizarSocio);
}
