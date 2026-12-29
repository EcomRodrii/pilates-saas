// Tentare Manager: cómo se ordena el día y la semana. PURO (sin `@/`): lo prueba el runner de Node.
//
// Fechas en la zona del estudio (`YYYY-MM-DD`, como devuelve el servidor). Las semanas empiezan en lunes.

import { addDias } from '../student/formato.ts';
import { ventanaLista } from '../student/agenda-instructora.ts';

interface ClaseConHora { inicio: string; fin: string; cancelada: boolean }

/** El lunes de la semana de un día. */
export function lunesDe(dia: string): string {
  const d = new Date(`${dia}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return dia;
  return addDias(dia, -((d.getUTCDay() + 6) % 7));
}

/** Los siete días de la semana que empieza en `lunes`. */
export function diasDeSemana(lunes: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDias(lunes, i));
}

/**
 * El día, partido como se mira desde la puerta:
 * - `ahora`: las que ya se pueden atender (la lista abre una hora antes) y no han terminado.
 * - `despues`: las que quedan.
 * - `antes`: las terminadas.
 * Cada grupo en orden de hora. Las canceladas se quedan en su sitio (se pintan apagadas).
 */
export function partirDia<T extends ClaseConHora>(clases: readonly T[], ahoraMs: number): { ahora: T[]; despues: T[]; antes: T[] } {
  const orden = [...clases].sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio));
  const ahora: T[] = [];
  const despues: T[] = [];
  const antes: T[] = [];
  for (const c of orden) {
    if (ahoraMs > Date.parse(c.fin)) antes.push(c);
    else if (!c.cancelada && ahoraMs >= ventanaLista(c).abreMs) ahora.push(c);
    else despues.push(c);
  }
  return { ahora, despues, antes };
}

/** Lo que cabe en una línea para quien lleva el negocio: clases y plazas ocupadas. Sin las canceladas. */
export function resumenDia(clases: ReadonlyArray<ClaseConHora & { confirmadas: number; aforo: number }>): {
  clases: number; ocupadas: number; plazas: number;
} {
  let n = 0;
  let ocupadas = 0;
  let plazas = 0;
  for (const c of clases) {
    if (c.cancelada) continue;
    n += 1;
    ocupadas += c.confirmadas;
    plazas += c.aforo;
  }
  return { clases: n, ocupadas, plazas };
}

export type EstadoClase = 'proxima' | 'en-curso' | 'finalizada' | 'cancelada';
export const NOMBRE_ESTADO: Record<EstadoClase, string> = {
  proxima: 'Próxima', 'en-curso': 'En curso', finalizada: 'Finalizada', cancelada: 'Cancelada',
};

/** En qué tramo está una clase. Cancelada manda; a la hora de inicio ya está en curso y a la de fin, finalizada. */
export function estadoClase(c: ClaseConHora, ahoraMs: number): EstadoClase {
  if (c.cancelada) return 'cancelada';
  if (ahoraMs < Date.parse(c.inicio)) return 'proxima';
  return ahoraMs < Date.parse(c.fin) ? 'en-curso' : 'finalizada';
}

/**
 * Contra qué clase escanea un instructor al tocar el QR en «Hoy». Solo sus clases con la lista abierta
 * (la misma ventana que manda el servidor); si hay una sola en marcha o por empezar, se abre sin preguntar.
 * `siguiente` es la primera que todavía no ha abierto, para poder decir a qué hora se podrá.
 */
export function clasesParaEscanear<T extends ClaseConHora>(clases: readonly T[], ahoraMs: number): { directa: T | null; abiertas: T[]; siguiente: T | null } {
  const orden = clases.filter(c => !c.cancelada).sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio));
  // Se abre como la lista (una hora antes), pero acaba con la clase: pasada su hora el servidor ya no admite.
  const abiertas = orden.filter(c => ahoraMs >= ventanaLista(c).abreMs && ahoraMs <= Date.parse(c.fin));
  const siguiente = orden.find(c => ventanaLista(c).abreMs > ahoraMs) ?? null;
  return { directa: abiertas.length === 1 ? abiertas[0] : null, abiertas, siguiente };
}
