// «Sin comprobar»: el tercer estado de asistencia (asistencia segura, Fase 0 de Manager, 21-dic-2026).
//
// Si nadie pasa lista en una clase que la pasa, el barrido nocturno cierra sus reservas como NO_ASISTIO con
// `asistencia_origen = 'SISTEMA'`. Eso no es «no vino»: nadie lo comprobó. El panel lo enseña aparte y no lo
// cuenta como falta. Solo se cobra si el estudio enciende `penalizar_no_show_automatico` (trigger de
// penalización, migración 20261221130000). Lo que marca una persona (`PERSONA`) sigue siendo «no vino».
//
// Las vistas de la alumna (racha, logros, «No viniste») no cambian en esta fase.
//
// Puro, sin I/O ni alias `@/`: lo prueba `node --test`.

export const ETIQUETA_SIN_COMPROBAR = 'Sin comprobar';
export const DETALLE_SIN_COMPROBAR = 'Nadie pasó lista: no cuenta como falta';

/** NO_ASISTIO que cerró el sistema sin que nadie pasara lista. Acepta filas de BD y objetos del panel. */
export function esSinComprobar(estado: unknown, origen: unknown): boolean {
  return estado === 'NO_ASISTIO' && origen === 'SISTEMA';
}

/** NO_ASISTIO marcado por una persona (o anterior a que se guardara el origen): una falta de verdad. */
export function esNoVinoComprobado(estado: unknown, origen: unknown): boolean {
  return estado === 'NO_ASISTIO' && origen !== 'SISTEMA';
}
