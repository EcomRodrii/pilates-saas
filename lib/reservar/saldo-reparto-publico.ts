import type { FilaSaldoReparto } from '../student/mis-bonos-servidor.ts';
import { postPublicoWidget } from '@/lib/reservar/api-publica';

/** Suscripción → sus filas de saldo por actividad. */
export type SaldosPorActividad = Record<string, FilaSaldoReparto[]>;

/**
 * El saldo por actividad de SUS cuotas, para «Mi cuenta» de la web y de la nativa: el mismo endpoint y la misma cuenta
 * que «Mi plan» en la app. `null` = no se ha podido leer (nunca un cero inventado). `base` vacío = mismo origen.
 */
export async function leerSaldosPorActividad(
  base: string, slug: string, studioId: string, suscripcionIds: string[],
): Promise<SaldosPorActividad | null> {
  const r = await postPublicoWidget(`${base}/api/public/mis-bonos`, { slug, semanaDe: suscripcionIds }, {
    studioId, slug, origenCors: 'query-slug',
  });
  if (!r.ok) return null;
  const semanas = (r.datos as { semanas?: { suscripcionId: string; reparto?: FilaSaldoReparto[] }[] } | null)?.semanas;
  if (!semanas) return null;
  return Object.fromEntries(semanas.flatMap((s) => (s.reparto ? [[s.suscripcionId, s.reparto]] : [])));
}
