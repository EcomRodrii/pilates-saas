// La fecha que se ENSEÑA de un recibo. En una renovación de cuota, `recibos.fecha_vencimiento` es el ancla:
// el `fecha_fin` que tenía la cuota, o sea el ÚLTIMO día cubierto. El ciclo nuevo empieza al día siguiente.
// El dato no se toca: de él cuelgan la entrega, los reintentos y los plazos.
//
// Quién es renovación de cuota lo dice el id, que es el origen: el cron y «Renovar mi plan» (`rec-renov-…-YYYY-MM`,
// con `-sa` si aún debe el alta), el generador del panel (`rec-venc-…`) y el parcial al día 1 (`rec-aline-…`).
// Un recibo hecho a mano (la fecha la eligió el estudio) o un bono (`…-YYYY-MM-DD`) se enseña tal cual.
// Puro y sin `@/`.
import { primerDiaDeCobro } from './renovacion-adoptable.ts';

const RENOVACION_DE_CUOTA = /^(rec-renov-.+-\d{4}-\d{2}(-sa)?|rec-venc-.+|rec-aline-.+)$/;

export const esRenovacionDeCuota = (reciboId: string | null | undefined): boolean => RENOVACION_DE_CUOTA.test(reciboId ?? '');

/**
 * La fecha de un recibo con su palabra. En una renovación de cuota lo que se enseña es el inicio del periodo, así
 * que no se le puede llamar vencimiento.
 */
export function rotuloDeFecha(r: { id: string; fechaVencimiento?: string | null }, formato: (iso: string) => string): string {
  const fecha = fechaDelCiclo(r);
  if (!fecha) return 'Sin fecha';
  return `${esRenovacionDeCuota(r.id) ? 'Periodo desde el' : 'Vence el'} ${formato(fecha)}`;
}

export function fechaDelCiclo(r: { id: string; fechaVencimiento?: string | null }): string | null {
  const venc = r.fechaVencimiento?.slice(0, 10);
  if (!venc) return null;
  // `rec-renov-…-YYYY-MM-DD` (bono) no acaba en «-dddd-dd», así que no entra.
  return RENOVACION_DE_CUOTA.test(r.id) ? primerDiaDeCobro(venc) : venc;
}
