// Lo que el panel dice de una baja con preaviso, a partir de lo que calcula la base (`baja_preaviso_evaluar`). Puro.

import { SIN_COBROS_NUEVOS } from '../billing/texto-cancelar-cuota.ts';

export interface BajaPreaviso {
  aplica: boolean;
  preavisoDias?: number;
  enPlazo?: boolean;
  siguienteCobro?: string;
  fechaLimite?: string;
  fechaEfectiva?: string;
  ultimoCobro?: string;
  cobroPendiente?: boolean;
  yaProgramada?: boolean;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** 'YYYY-MM-DD' → «1 de febrero de 2027» (sin pasar por Date: nada que se corra con la zona del navegador). */
export function fechaLarga(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${d} de ${MESES[m - 1]} de ${y}`;
}

/** Frases de la ventana de confirmación, en el orden en que se leen. */
export function frasesBajaPreaviso(b: BajaPreaviso): string[] {
  if (!b.aplica || !b.fechaEfectiva || !b.ultimoCobro) return [];
  const f: string[] = [];
  if (b.enPlazo) {
    f.push(`Entra en plazo: ${b.preavisoDias} días antes del cobro del ${fechaLarga(b.siguienteCobro!)} (el último día era el ${fechaLarga(b.fechaLimite!)}).`);
    f.push(`La baja es efectiva el ${fechaLarga(b.fechaEfectiva)}. El último cobro es el del ${fechaLarga(b.ultimoCobro)}, ya hecho: no se cobra el siguiente.`);
  } else {
    f.push(`Fuera de plazo: el último día para avisar era el ${fechaLarga(b.fechaLimite!)}.`);
    f.push(`Se aplica el siguiente ciclo: se cobra una vez más el ${fechaLarga(b.ultimoCobro)} y la baja es efectiva el ${fechaLarga(b.fechaEfectiva)}. Sin cobros extra ni segunda renovación.`);
  }
  f.push('Hasta entonces sigue con su plaza y puede reservar.');
  if (b.cobroPendiente) f.push('Tiene un cobro pendiente: la baja no lo cancela, se sigue reclamando.');
  return f;
}

export function resumenBajaConfirmada(b: BajaPreaviso): string {
  return b.fechaEfectiva ? `Baja efectiva el ${fechaLarga(b.fechaEfectiva)}${b.enPlazo ? '' : ' (siguiente ciclo, fuera de plazo)'}` : 'Baja programada';
}

/**
 * Lo que dice la cabecera de «Cancelar la suscripción» sobre la baja al final del periodo (I-039): la misma fecha y el
 * mismo cobro que las frases del preaviso. Con preaviso, hasta que la base conteste no se da fecha ni se promete nada.
 * `hasta` = null mientras no se sabe. `cobros` = la frase de `textoCobrosAlCancelar(…, 'al-final')`, que se queda sin
 * «no se generarán cobros nuevos» cuando eso no es seguro; lo de los recibos pendientes se sigue diciendo.
 */
export function cabeceraBajaAlFinal(e: {
  conPreaviso: boolean; vista: BajaPreaviso | null; fechaFin: string | null;
  cobros: string; fecha: (iso: string) => string;
}): { hasta: string | null; cobros: string; calculada: boolean } {
  const soloPendientes = e.cobros.replace(SIN_COBROS_NUEVOS, '').trim();
  if (e.conPreaviso && !e.vista) return { hasta: null, cobros: soloPendientes, calculada: false };
  if (e.vista?.aplica && e.vista.fechaEfectiva) {
    return { hasta: e.fecha(e.vista.fechaEfectiva), cobros: e.vista.enPlazo ? e.cobros : soloPendientes, calculada: true };
  }
  return { hasta: e.fechaFin ? e.fecha(e.fechaFin) : null, cobros: e.cobros, calculada: true };
}
