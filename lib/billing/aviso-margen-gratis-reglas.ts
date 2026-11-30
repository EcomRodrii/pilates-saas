// ─────────────────────────────────────────────────────────────────────────────
// Cuándo se le escribe a la propietaria de un estudio gratis que se ha pasado del
// límite (texto y momentos aprobados por el fundador el 30-nov-2026): un correo
// al empezar el margen y otro cuando quedan 2 días o menos para el cierre.
//
// Aquí NO se decide quién se cierra ni cuándo: la fase, los días y la fecha de
// cierre vienen ya derivados de plan-gratis.ts, la misma derivación que usa el
// gate. Esto solo dice si toca escribir.
//
// Puro, sin `@/`: se prueba con `node --test`.
// ─────────────────────────────────────────────────────────────────────────────

import { estudiosDelInterruptor } from '../asistente/interruptor.ts';
import { franjaLocalDe } from '../utils.ts';
import type { FaseGratis } from './plan-gratis.ts';

export type TipoAvisoMargen = 'inicio' | 'ultimo';

/** Con estos días o menos para el cierre toca el último aviso (y ya no el primero). */
export const DIAS_ULTIMO_AVISO = 2;
/** Solo de 9:00 a 20:59, hora de Madrid: el cron corre a todas horas. */
export const HORA_DESDE = 9;
export const HORA_HASTA = 21;
/** Intentos por pasada (cada hora): Resend da 100 correos al día, compartidos con los códigos de acceso. */
export const MAX_AVISOS_POR_PASADA = 5;

/**
 * `AVISO_MARGEN_GRATIS` apagado = no se lee ni se manda nada. `on` o
 * `estudios:<id1>,<id2>` lo encienden (el mismo formato que `encendidaPara`, que
 * es quien decide estudio a estudio).
 */
export function avisoMargenConfigurado(valor: string | undefined): boolean {
  return (valor ?? '').trim() === 'on' || (estudiosDelInterruptor(valor)?.length ?? 0) > 0;
}

export function enHorarioDeAviso(ahora: Date): boolean {
  const { hora } = franjaLocalDe(ahora.toISOString());
  return hora >= HORA_DESDE && hora < HORA_HASTA;
}

/**
 * Qué correo toca, si toca alguno. `enviados` son los tipos que ya salieron para
 * ESA fecha de cierre: un margen nuevo (otra fecha) vuelve a avisar.
 */
export function tocaAvisoMargen(entrada: {
  fase: FaseGratis; diasRestantes: number; enviados: ReadonlySet<TipoAvisoMargen>;
}): TipoAvisoMargen | null {
  const { fase, diasRestantes, enviados } = entrada;
  // Fuera del margen (dentro del límite, sin medir o ya cerrado) no se escribe.
  if (fase !== 'MARGEN' || diasRestantes < 1) return null;
  const tipo: TipoAvisoMargen = diasRestantes <= DIAS_ULTIMO_AVISO ? 'ultimo' : 'inicio';
  return enviados.has(tipo) ? null : tipo;
}
