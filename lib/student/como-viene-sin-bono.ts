// El caso de «sin nada que la cubra» de UNA clase, montado con los datos que la
// app ya tiene (P01). La decisión está en `comoVieneSinBono` (como-se-paga.ts);
// aquí solo se juntan las piezas para que la ficha, la hoja y la tienda la
// calculen igual. Puro, sin `@/`.

import { comoVieneSinBono, type ComoVieneSinBono } from './como-se-paga.ts';
import { desdeImporte, opcionesDeClase, type OpcionDeClase, type OpcionesDeClase } from '../reservar/opciones-de-clase.ts';
import { importeDeClaseSuelta, planDeClaseSuelta } from '../reservas/clase-suelta.ts';
import type { PlanTarifa } from '../types.ts';
import type { Bono, Clase } from './tipos.ts';

export interface SinBonoDeClase {
  caso: ComoVieneSinBono;
  opciones: OpcionesDeClase;
}

/**
 * Las opciones de pago de una clase. Las cuotas solo entran cuando no hay suelta ni bono que pagar: entonces son la
 * única forma de venir, y callarlas era decir «no se vende nada que sirva» de algo que la tienda sí vende (I-018).
 */
export function opcionesParaClase(o: {
  planes: readonly PlanTarifa[]; tipoClaseId: string | null; precioPuntualSesion?: number | null;
}): OpcionesDeClase & { cuota?: OpcionDeClase } {
  const base = opcionesDeClase(o);
  if (base.precioEspecial || desdeImporte(base.opciones) != null) return base;
  const conCuotas = opcionesDeClase({ ...o, conCuotas: true });
  const cuota = conCuotas.opciones.find((x) => x.tipo === 'cuota' && !x.noPagable);
  return cuota ? { ...conCuotas, cuota } : base;
}

/**
 * Las tarifas que de verdad se le pueden vender para esta clase: el cobro rechaza una segunda cuota mensual viva o en
 * pausa (`cuota-ya-activa`), y con la clase llena no se vende ninguna (`opciones-clase`).
 */
export function planesQueSeLePuedenVender(
  planes: readonly PlanTarifa[],
  bonos: readonly Pick<Bono, 'tipoPlan' | 'estado'>[],
  plazasLibres: number | null | undefined,
): PlanTarifa[] {
  const conCuota = bonos.some((b) => b.tipoPlan === 'MENSUAL' && (b.estado === 'activo' || b.estado === 'pausado'));
  const llena = typeof plazasLibres === 'number' && plazasLibres <= 0;
  return planes.filter((p) => !(p.tipo === 'MENSUAL' && (conCuota || llena)));
}

/**
 * `null` si no aplica: la clase no trae el ajuste de «exigir plan» (payload
 * viejo) — entonces se reserva como siempre y decide el servidor.
 */
export function sinBonoDeClase(
  clase: Pick<Clase, 'tipoClaseId' | 'precioPuntual' | 'exigePlan'>,
  planes: readonly PlanTarifa[] | null | undefined,
  pagosOnline: boolean,
): SinBonoDeClase | null {
  if (clase.exigePlan == null) return null;
  const lista = planes ?? [];
  const opciones = opcionesParaClase({ planes: lista, tipoClaseId: clase.tipoClaseId, precioPuntualSesion: clase.precioPuntual });
  const caso = comoVieneSinBono({
    exigePlan: clase.exigePlan,
    pagosOnline,
    desde: desdeImporte(opciones.opciones),
    haySuelta: opciones.opciones.some((o) => o.tipo === 'suelta' && !o.noPagable),
    cuotaCadaMeses: opciones.cuota?.meses ?? null,
    precioEspecial: opciones.precioEspecial,
    importeEnEstudio: importeDeClaseSuelta(clase.precioPuntual, planDeClaseSuelta(lista, clase.tipoClaseId)),
  });
  return { caso, opciones };
}
