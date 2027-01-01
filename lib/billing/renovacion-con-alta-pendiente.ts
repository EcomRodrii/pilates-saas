// ─────────────────────────────────────────────────────────────────────────────
// Una cuota vencida cuyo recibo de ALTA sigue sin marcar como cobrado.
//
// El cron de renovaciones no crea nada mientras la cuota tenga CUALQUIER recibo
// pendiente. Con un estudio que cobra en mano y no ha marcado el recibo con el
// que asignó la cuota, eso la deja parada para siempre.
//
// ⚠️ Un recibo pendiente que no es renovación puede ser el del mes SIGUIENTE,
// hecho a mano con antelación: ni la fecha, ni el concepto, ni `es_renovacion`
// lo distinguen del alta. Por eso el alta se reconoce por su ORIGEN: la marca
// que le pone al crearla el propio alta de la cuota (`idReciboDeAlta`). Un
// recibo sin esa marca (todos los anteriores a ella) no autoriza nada.
//
// Y aun con alta reconocida, los recibos no tienen columna de periodo: si hay
// cualquier otro que pudiera ser el del mes siguiente, no se crea nada.
//
// Puro y sin alias `@/`, para fijarlo con `node --test`.
// ─────────────────────────────────────────────────────────────────────────────

import { primerDiaDeCobro } from './renovacion-adoptable.ts';

/** El id con el que nace el recibo de alta de ESA cuota. Es su marca de origen. */
export const idReciboDeAlta = (suscripcionId: string) => `rec-alta-${suscripcionId}`;

// El sufijo es lo que impide que la adopción le programe después un cobro automático.
const SUFIJO_SIN_COBRO_AUTOMATICO = '-sa';

export const idRenovacionConAltaPendiente = (suscripcionId: string, mes: string) =>
  `rec-renov-${suscripcionId}-${mes}${SUFIJO_SIN_COBRO_AUTOMATICO}`;

export const esRenovacionConAltaPendiente = (reciboId: string) => /^rec-renov-.+-\d{4}-\d{2}-sa$/.test(reciboId);

/**
 * ¿Esta cuota ya tuvo su renovación «debiendo el alta» para este periodo o en este mes?
 * Entonces no se le crea ni se le programa otra: ni si el estudio anuló aquella (decidió
 * no cobrar ese mes), ni si la cobró y la cuota sigue vencida porque venía de meses atrás.
 * Lo segundo dura hasta que la cuota se ponga al día (su fin llegue al mes en que nació
 * aquella renovación), no solo hasta que cambie el mes natural.
 *
 * `recibos`: los de ESA cuota, en cualquier estado. `mes`: `yyyy-mm`.
 */
export function yaRenovadaDebiendoElAlta(
  recibos: readonly { id: string; fechaVencimiento: string | null }[],
  fechaFin: string | null,
  mes: string,
): boolean {
  return recibos.some(r => {
    if (!esRenovacionConAltaPendiente(r.id)) return false;
    const nacioEn = r.id.slice(-SUFIJO_SIN_COBRO_AUTOMATICO.length - 7, -SUFIJO_SIN_COBRO_AUTOMATICO.length);
    if (nacioEn === mes) return true;
    if (!fechaFin) return false;
    // De este periodo: vence al día siguiente del fin (las anteriores a ene-2027, el mismo día del fin).
    const fin = fechaFin.slice(0, 10);
    const vence = r.fechaVencimiento?.slice(0, 10);
    return fin.slice(0, 7) < nacioEn || vence === fin || vence === primerDiaDeCobro(fin);
  });
}

export interface ReciboDeLaSocia {
  id: string;
  suscripcionId: string | null;
  estado: string | null;
  esRenovacion: boolean | null;
  /** `recibos.fecha_vencimiento`, `yyyy-mm-dd`. */
  fechaVencimiento: string | null;
}

/**
 * ¿Se puede crear la renovación de esta cuota debiendo aún su alta?
 *
 * `recibos` son TODOS los de la socia en el estudio, en cualquier estado. Sí, solo si:
 *  · el único recibo de la cuota es su alta, marcada de origen y pendiente; y
 *  · ella no tiene ningún otro recibo sin anular (colgado de otra cuota o de
 *    ninguna) con vencimiento igual o posterior al del alta, o sin vencimiento.
 */
export function soloDebeElAlta(
  suscripcionId: string,
  fechaFin: string | null,
  recibos: readonly ReciboDeLaSocia[],
): boolean {
  if (!fechaFin) return false;
  const deLaCuota = recibos.filter(r => r.suscripcionId === suscripcionId);
  if (deLaCuota.length !== 1) return false;
  const [alta] = deLaCuota;
  if (alta.id !== idReciboDeAlta(suscripcionId)) return false;
  if (alta.estado !== 'PENDIENTE' || alta.esRenovacion === true) return false;
  const desde = alta.fechaVencimiento?.slice(0, 10);
  if (!desde || desde > fechaFin.slice(0, 10)) return false;
  return recibos.every(r => r.id === alta.id
    || r.estado === 'ANULADO'
    || (!!r.fechaVencimiento && r.fechaVencimiento.slice(0, 10) < desde));
}
