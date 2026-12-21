// Aviso al quitar un no-show cuya penalización ya movió dinero (asistencia segura, 21-dic-2026).
//
// Al devolver un NO_ASISTIO a CONFIRMADA, el trigger de penalización anula la penalización solo mientras no hay
// dinero en juego (DETECTADA, PENDIENTE_APROBACION, OMITIDA_*). Desde RECIBO_CREADO no toca nada a propósito:
// deshacer un cobro es una decisión de dinero que no se toma sola. Pero la persona que corrige la asistencia
// tiene que saberlo, porque el recibo sigue vivo (y en cobro automático, programado). Esto dice qué queda y
// dónde se resuelve; nunca devuelve ni anula nada.
//
// Puro, sin I/O ni alias `@/`: lo prueba `node --test`.

import { formatEuro } from '../utils.ts';

export interface PenalizacionDeReserva {
  estado: string;
  importe: number;
}

/** El texto del aviso, o null si no hay nada que avisar (sin penalización, anulada o ya devuelta). */
export function avisoAlQuitarNoShow(p: PenalizacionDeReserva | null | undefined): string | null {
  if (!p) return null;
  const importe = Number.isFinite(p.importe) ? formatEuro(p.importe) : 'su importe';
  switch (p.estado) {
    case 'RECIBO_CREADO':
      return `No-show quitado. Su penalización de ${importe} sigue con un recibo pendiente: anúlalo en Cobros si no corresponde.`;
    case 'FALLIDA':
      return `No-show quitado. El cobro de su penalización de ${importe} falló y el recibo sigue en Cobros: anúlalo si no corresponde.`;
    case 'COBRADA':
      return `No-show quitado, pero su penalización de ${importe} ya está cobrada. Si no correspondía, devuélvela desde Cobros.`;
    default:
      return null;
  }
}
