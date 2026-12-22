// «Sin comprobar»: el tercer estado de asistencia (asistencia segura, Fase 0 de Manager, 21-dic-2026).
//
// Si nadie pasa lista en una clase que la pasa, el barrido nocturno cierra sus reservas como NO_ASISTIO con
// `asistencia_origen = 'SISTEMA'`. Eso no es «no vino»: nadie lo comprobó. El panel lo enseña aparte y no lo
// cuenta como falta. Solo se cobra si el estudio enciende `penalizar_no_show_automatico` (trigger de
// penalización, migración 20261221130000). Lo que marca una persona (`PERSONA`) sigue siendo «no vino».
//
// Las vistas de la alumna (historial, racha, logro del mes, movimientos del bono) usan `estadoParaLaAlumna`: a ella
// no se le dice «No viniste» ni se le rompe la racha por algo que nadie comprobó.
//
// Puro, sin I/O ni alias `@/`: lo prueba `node --test`.

export const ETIQUETA_SIN_COMPROBAR = 'Sin comprobar';
export const DETALLE_SIN_COMPROBAR = 'Nadie pasó lista: no cuenta como falta';

/** NO_ASISTIO que cerró el sistema sin que nadie pasara lista. Acepta filas de BD y objetos del panel. */
export function esSinComprobar(estado: unknown, origen: unknown): boolean {
  return estado === 'NO_ASISTIO' && origen === 'SISTEMA';
}

/**
 * El estado de una reserva tal como lo cuenta lo que ve o gana la alumna (su historial, su racha, su logro del mes).
 * «Sin comprobar» no es una falta suya: nadie pasó lista. Se lee como una reserva de clase pasada que nadie marcó
 * (CONFIRMADA), que es lo que ya hacen esas vistas con las clases sin marcar: ni «No viniste», ni racha rota.
 * Lo que marcó una persona (o anterior al origen) sigue siendo NO_ASISTIO.
 */
export function estadoParaLaAlumna<T extends string>(estado: T, origen: unknown): T | 'CONFIRMADA' {
  return esSinComprobar(estado, origen) ? 'CONFIRMADA' : estado;
}

/** NO_ASISTIO marcado por una persona (o anterior a que se guardara el origen): una falta de verdad. */
export function esNoVinoComprobado(estado: unknown, origen: unknown): boolean {
  return estado === 'NO_ASISTIO' && origen !== 'SISTEMA';
}
