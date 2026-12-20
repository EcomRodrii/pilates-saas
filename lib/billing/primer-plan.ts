// ¿Ha tenido ya esta clienta su PRIMER PLAN DE VERDAD en el estudio? Es lo que
// decide si se le cobra matrícula.
//
// No cuentan (decisiones del fundador):
//  · la clase de prueba ni una clase suelta (PUNTUAL) — 2-oct-2026;
//  · una cortesía (`suscripciones.es_cortesia`) — 19-dic-2026: regalar un plan
//    no exime de la matrícula, que se cobra con el primer plan de PAGO.
// Una suscripción cuyo plan ya no existe SÍ cuenta: ante la duda, no se cobra.
//
// Un único cálculo para el panel (`dbSocioTieneAlgunPlan`) y los checkouts
// (`primeraVezConPlan`). El TPV lo repite en SQL (`registrar_venta_pos`, migr
// 20261220140000) con la misma condición.
//
// Sin alias `@/`: se prueba con `node --test`.

import type { SupabaseClient } from '@supabase/supabase-js';

export interface ConteoSuscripciones {
  todas: number;
  /** De un plan de prueba. */
  pruebas: number;
  /** De una clase suelta (PUNTUAL) que no es de prueba. */
  sueltas: number;
  /** Cortesías de un plan que no es de prueba ni suelto (las otras ya se han restado). */
  cortesias: number;
}

/** Cuántos planes «de verdad» (de pago) ha tenido. 0 = el siguiente es su primero. */
export function planesDePago(c: ConteoSuscripciones): number {
  return Math.max(0, c.todas - c.pruebas - c.sueltas - c.cortesias);
}

/**
 * Cuenta sus suscripciones en el estudio. `null` si alguna lectura falla: quien
 * llama decide (las dos llamadas lo tratan como «ya tenía»: no cobrar ante la duda).
 */
export async function contarPlanesDePago(
  db: SupabaseClient,
  studioId: string,
  socioId: string,
): Promise<number | null> {
  const base = () => db.from('suscripciones');
  const [todas, pruebas, sueltas, cortesias] = await Promise.all([
    base().select('id', { count: 'exact', head: true })
      .eq('studio_id', studioId).eq('socio_id', socioId),
    base().select('id, planes_tarifa!inner(es_prueba)', { count: 'exact', head: true })
      .eq('studio_id', studioId).eq('socio_id', socioId).eq('planes_tarifa.es_prueba', true),
    base().select('id, planes_tarifa!inner(tipo, es_prueba)', { count: 'exact', head: true })
      .eq('studio_id', studioId).eq('socio_id', socioId).eq('planes_tarifa.tipo', 'PUNTUAL').eq('planes_tarifa.es_prueba', false),
    base().select('id, planes_tarifa!inner(tipo, es_prueba)', { count: 'exact', head: true })
      .eq('studio_id', studioId).eq('socio_id', socioId).eq('es_cortesia', true)
      .eq('planes_tarifa.es_prueba', false).neq('planes_tarifa.tipo', 'PUNTUAL'),
  ]);
  if (todas.error || pruebas.error || sueltas.error || cortesias.error || todas.count == null) return null;
  return planesDePago({
    todas: todas.count, pruebas: pruebas.count ?? 0, sueltas: sueltas.count ?? 0, cortesias: cortesias.count ?? 0,
  });
}

export type DecisionMatricula =
  | { cobrar: true; importeCatalogo: number }
  | { cobrar: false; motivo: 'SIN_MATRICULA' | 'NO_ES_PRIMER_PLAN' | 'NO_SE_SABE' | 'CORTESIA' | 'EXIMIDA' };

/**
 * ¿Se cobra matrícula al asignar este plan? El IMPORTE final lo decide
 * `reservar_matricula` en la base (promoción de matrícula gratis); esto solo dice
 * si toca. `planesPrevios` null = no se ha podido saber → no se cobra.
 */
export function decidirMatricula(e: {
  matriculaCatalogo: number | null | undefined;
  planesPrevios: number | null;
  esCortesia: boolean;
  eximida: boolean;
}): DecisionMatricula {
  const importe = Number(e.matriculaCatalogo ?? 0);
  if (!(importe > 0)) return { cobrar: false, motivo: 'SIN_MATRICULA' };
  // Lo regalado no se cobra, tampoco su matrícula; pero tampoco la «gasta».
  if (e.esCortesia) return { cobrar: false, motivo: 'CORTESIA' };
  if (e.planesPrevios === null) return { cobrar: false, motivo: 'NO_SE_SABE' };
  if (e.planesPrevios > 0) return { cobrar: false, motivo: 'NO_ES_PRIMER_PLAN' };
  if (e.eximida) return { cobrar: false, motivo: 'EXIMIDA' };
  return { cobrar: true, importeCatalogo: importe };
}

/**
 * ¿Saldría gratis la matrícula por la promoción del plan («gratis hasta tal fecha /
 * para las N primeras»)? Solo para AVISAR antes de confirmar: quien decide y gasta
 * la plaza es `reservar_matricula` (migr 20260911013944), con esta misma condición.
 */
export function promocionMatriculaVigente(
  plan: { matriculaGratisHasta?: string | null; matriculaGratisCupos?: number | null; matriculaGratisUsados?: number | null },
  hoyISO: string,
): boolean {
  const hasta = plan.matriculaGratisHasta?.slice(0, 10) ?? null;
  const cupos = plan.matriculaGratisCupos ?? null;
  if (hasta === null && cupos === null) return false;
  return (hasta === null || hoyISO <= hasta) && (cupos === null || (plan.matriculaGratisUsados ?? 0) < cupos);
}

/**
 * ¿Tiene una venta de la Caja con un plan de pago cobrada o por cobrar y aún sin
 * entregar? Esa venta ya decidió su matrícula (la suscripción llega después): la misma
 * regla que `asignar_plan_completo` y `registrar_venta_pos` (migr 20261220190000).
 * `null` si alguna lectura falla.
 */
export async function ventaCajaConPlanSinEntregar(db: SupabaseClient, studioId: string, socioId: string, o: { soloMensual?: boolean } = {}): Promise<boolean | null> {
  const ventas = await db.from('ventas_pos').select('id')
    .eq('studio_id', studioId).eq('socio_id', socioId).in('estado', ['PAGADA', 'PENDIENTE_PAGO']);
  if (ventas.error) return null;
  const ids = (ventas.data ?? []).map(v => v.id as string);
  if (ids.length === 0) return false;
  const lineas = await db.from('ventas_pos_lineas').select('referencia_id')
    .in('venta_id', ids).eq('tipo', 'PLAN').is('suscripcion_id', null);
  if (lineas.error) return null;
  const planes = [...new Set((lineas.data ?? []).map(l => l.referencia_id as string | null).filter((x): x is string => Boolean(x)))];
  if (planes.length === 0) return false;
  const tipos = await db.from('planes_tarifa').select('id, tipo, es_prueba').eq('studio_id', studioId).in('id', planes);
  if (tipos.error) return null;
  return (tipos.data ?? []).some(p => (o.soloMensual ? p.tipo === 'MENSUAL' : p.es_prueba !== true && p.tipo !== 'PUNTUAL'));
}
