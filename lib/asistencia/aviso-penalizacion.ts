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

/**
 * El mismo aviso para quien no ve dinero (la gerencia: `puedeVerFinanzas`). La RLS le oculta `penalizaciones`, así
 * que en el panel no le salía nada y el recibo seguía vivo sin que nadie lo supiera; en Manager lo lee el servidor
 * y aquí se dice qué queda sin el importe, y a quién avisar.
 */
export function avisoAlQuitarNoShowParaRol(p: PenalizacionDeReserva | null | undefined, verDinero: boolean): string | null {
  if (verDinero) return avisoAlQuitarNoShow(p);
  if (!p) return null;
  switch (p.estado) {
    case 'RECIBO_CREADO':
    case 'FALLIDA':
      return 'No-show quitado. Su penalización ya tenía un recibo: avisa a la propietaria para que lo revise.';
    case 'COBRADA':
      return 'No-show quitado, pero su penalización ya está cobrada. Avisa a la propietaria por si hay que devolverla.';
    default:
      return null;
  }
}
