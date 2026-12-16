// ─────────────────────────────────────────────────────────────────────────────
// Una cuota vencida cuyo recibo de ALTA sigue sin marcar como cobrado.
//
// El cron de renovaciones no crea nada mientras la cuota tenga CUALQUIER recibo
// pendiente. Con un estudio que cobra en mano y no ha marcado el recibo con el
// que asignó la cuota, eso la deja parada para siempre: cobrar ese recibo no
// renueva (no es `es_renovacion`) y el que sí renovaría no se crea nunca.
//
// Puro y sin alias `@/`, para fijarlo con `node --test`. Ante cualquier duda,
// bloquea (lo de siempre): el error caro es crear el segundo recibo de un mismo mes.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Días que tiene que haber entre el vencimiento del recibo pendiente y el fin de
 * la cuota para darlo por «del periodo que acaba». Un recibo emitido a última hora
 * puede ser ya el del mes siguiente, hecho a mano y sin marcar como renovación.
 */
const DIAS_MINIMOS_ANTES_DEL_FIN = 20;

export interface ReciboVivoDeCuota {
  estado: string | null;
  esRenovacion: boolean | null;
  /** `recibos.fecha_vencimiento`, `yyyy-mm-dd`. */
  fechaVencimiento: string | null;
}

/**
 * ¿Se puede crear la renovación de esta cuota aunque tenga estos recibos vivos?
 * Solo si hay alguno y TODOS son recibos pendientes, que no son renovación y que
 * son del periodo que acaba. Sin recibos devuelve `false`: ese es el camino normal.
 */
export function soloDebeElAlta(recibos: readonly ReciboVivoDeCuota[], fechaFin: string | null): boolean {
  if (recibos.length === 0 || !fechaFin) return false;
  const tope = new Date(`${fechaFin.slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(tope.getTime())) return false;
  tope.setUTCDate(tope.getUTCDate() - DIAS_MINIMOS_ANTES_DEL_FIN);
  const limite = tope.toISOString().slice(0, 10);
  return recibos.every(r =>
    r.estado === 'PENDIENTE'
    && r.esRenovacion !== true
    && !!r.fechaVencimiento && r.fechaVencimiento.slice(0, 10) <= limite);
}
