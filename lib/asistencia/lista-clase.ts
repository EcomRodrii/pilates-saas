// La lista de una clase, igual en la app de la instructora y en el panel (Fase 1 de Manager, 21-dic-2026).
//
// Cada reserva con plaza cae en uno de cinco estados, que salen de `reservas.estado` y
// `reservas.asistencia_origen` (nunca de un estado nuevo en la tabla):
//
//   por-marcar     CONFIRMADA. Nadie ha dicho nada todavía.
//   vino           ASISTIDA que marcó una persona (lista, QR, mostrador).
//   vino-auto      ASISTIDA que marcó el sistema: clase sin lista, al terminar (`checkin-automatico`).
//   no-vino        NO_ASISTIO que marcó una persona. Una falta de verdad.
//   sin-comprobar  NO_ASISTIO que cerró el barrido nocturno sin que nadie pasara lista. No es falta
//                  (ver `sin-comprobar.ts`: solo se cobra si el estudio lo enciende).
//
// Los contadores son los de la propuesta (§8.3): reservas y cuántas vinieron siempre; «sin comprobar»
// y «no vino» solo si hay alguna. Lo que queda por marcar se deduce de los dos primeros.
//
// Acepta los dos vocabularios a propósito: el de la base de datos (panel) y el de la API de la
// instructora (`por-marcar` / `asistio` / `no-vino`), que no cambia para no romper una pantalla
// abierta con el JavaScript de antes del despliegue.
//
// Puro, sin I/O ni alias `@/`: lo prueba `node --test`.

import { ETIQUETA_SIN_COMPROBAR, esSinComprobar } from './sin-comprobar.ts';

export type EstadoFila = 'por-marcar' | 'vino' | 'vino-auto' | 'no-vino' | 'sin-comprobar';

/** De la base de datos (`reservas.estado`) o de la API de la instructora (`EstadoEnLista`). */
export type EstadoAsistencia =
  | 'CONFIRMADA' | 'ASISTIDA' | 'NO_ASISTIO'
  | 'por-marcar' | 'asistio' | 'no-vino';

/** `reservas.asistencia_origen`. `null`/ausente en filas antiguas: cuenta como persona. */
export type OrigenAsistencia = 'PERSONA' | 'SISTEMA' | null | undefined;

/** Estado de la fila. `null` si la reserva no tiene plaza en la clase (espera, cancelada, por aprobar). */
export function estadoFila(estado: string, origen?: string | null): EstadoFila | null {
  switch (estado) {
    case 'CONFIRMADA':
    case 'por-marcar':
      return 'por-marcar';
    case 'ASISTIDA':
    case 'asistio':
      return origen === 'SISTEMA' ? 'vino-auto' : 'vino';
    case 'NO_ASISTIO':
    case 'no-vino':
      return esSinComprobar('NO_ASISTIO', origen) ? 'sin-comprobar' : 'no-vino';
    default:
      return null;
  }
}

export function vino(f: EstadoFila): boolean {
  return f === 'vino' || f === 'vino-auto';
}

export interface ContadoresLista {
  /** Con plaza: por marcar + vinieron + no vinieron + sin comprobar. */
  reservas: number;
  vinieron: number;
  porMarcar: number;
  noVinieron: number;
  sinComprobar: number;
}

export function contadoresLista(filas: Iterable<EstadoFila | null>): ContadoresLista {
  const c: ContadoresLista = { reservas: 0, vinieron: 0, porMarcar: 0, noVinieron: 0, sinComprobar: 0 };
  for (const f of filas) {
    if (!f) continue;
    c.reservas++;
    if (vino(f)) c.vinieron++;
    else if (f === 'por-marcar') c.porMarcar++;
    else if (f === 'no-vino') c.noVinieron++;
    else c.sinComprobar++;
  }
  return c;
}

/** Directamente de reservas de la base de datos (el panel). */
export function contadoresDeReservas(reservas: Iterable<{ estado: string; asistenciaOrigen?: string | null }>): ContadoresLista {
  const filas: (EstadoFila | null)[] = [];
  for (const r of reservas) filas.push(estadoFila(r.estado, r.asistenciaOrigen));
  return contadoresLista(filas);
}

/** «3 de 8 han venido» mientras la clase está viva; «3 de 8 vinieron» cuando ya pasó. */
export function textoVinieron(c: Pick<ContadoresLista, 'vinieron' | 'reservas'>, terminada: boolean): string {
  const verbo = terminada
    ? (c.vinieron === 1 ? 'vino' : 'vinieron')
    : (c.vinieron === 1 ? 'ha venido' : 'han venido');
  return `${c.vinieron} de ${c.reservas} ${verbo}`;
}

/** Lo que acompaña a la cifra principal, solo si hay: «1 sin comprobar», «2 no vinieron». */
export function textosExtra(c: Pick<ContadoresLista, 'sinComprobar' | 'noVinieron'>): string[] {
  const extra: string[] = [];
  if (c.sinComprobar > 0) extra.push(`${c.sinComprobar} ${ETIQUETA_SIN_COMPROBAR.toLowerCase()}`);
  if (c.noVinieron > 0) extra.push(`${c.noVinieron} no ${c.noVinieron === 1 ? 'vino' : 'vinieron'}`);
  return extra;
}

/** Lo que se lee a la derecha de una fila que ya no se toca, o debajo del nombre. */
export const ETIQUETA_FILA: Record<EstadoFila, string> = {
  'por-marcar': 'Por marcar',
  vino: 'Ha venido',
  'vino-auto': 'Automático',
  'no-vino': 'No vino',
  'sin-comprobar': ETIQUETA_SIN_COMPROBAR,
};

/** Por qué lo marcó el sistema, para quien pregunte (título, lector de pantalla). */
export const DETALLE_AUTOMATICO = 'Esta clase no pasa lista: se dio por venida al terminar';

/**
 * ¿Puede la instructora tocar esta fila? Solo marcar o quitar «Asistió» (decisión 14-sep-2026):
 * «no vino» y «sin comprobar» abren o cierran una falta y eso lo decide el estudio.
 */
export function instructoraPuedeTocar(f: EstadoFila): boolean {
  return f === 'por-marcar' || vino(f);
}
