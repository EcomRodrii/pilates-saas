// El caso de «sin nada que la cubra» de UNA clase, montado con los datos que la
// app ya tiene (P01). La decisión está en `comoVieneSinBono` (como-se-paga.ts);
// aquí solo se juntan las piezas para que la ficha, la hoja y la tienda la
// calculen igual. Puro, sin `@/`.

import { comoVieneSinBono, type ComoVieneSinBono } from './como-se-paga.ts';
import { desdeImporte, opcionesDeClase, type OpcionDeClase, type OpcionesDeClase } from '../reservar/opciones-de-clase.ts';
import { importeDeClaseSuelta, planDeClaseSuelta } from '../reservas/clase-suelta.ts';
import type { PlanTarifa } from '../types.ts';
import type { Bono, Clase, Pago } from './tipos.ts';
import { cuotaSinPagar, type CuotaSinPagar } from './mi-plan-vista.ts';
import { euros } from './formato.ts';

export interface SinBonoDeClase {
  caso: ComoVieneSinBono;
  opciones: OpcionesDeClase & { cuota?: OpcionDeClase };
}

/**
 * Las tarifas menos las cuotas que el cobro rechazaría (`cobroCuotaOnline`, `cuota-ya-activa`): con una mensual activa o
 * en pausa no se vende otra —tampoco si ya pasó su fecha—, y la misma solo cuando esa fecha pasó.
 */
function sinCuotasRechazadas(
  planes: readonly PlanTarifa[], suscripciones: readonly SuscripcionViva[], hoy: string,
): PlanTarifa[] {
  const mensuales = new Set(planes.filter((p) => p.tipo === 'MENSUAL').map((p) => p.id));
  const vivas = suscripciones.filter((s) => (s.estado === 'ACTIVA' || s.estado === 'PAUSADA') && mensuales.has(s.planId));
  return planes.filter((p) => p.tipo !== 'MENSUAL' || !vivas.some((s) => s.planId !== p.id || !s.fechaFin || s.fechaFin >= hoy));
}

export interface SuscripcionViva { planId: string; estado: string; fechaFin?: string | null }

/**
 * Las opciones de pago de una clase. Las cuotas solo entran cuando no hay suelta ni bono que pagar: entonces son la
 * única forma de venir, y callarlas era decir «no se vende nada que sirva» de algo que la tienda sí vende (I-018).
 * Con la clase llena no entran: ahí solo se venden bonos (`opciones-clase`).
 */
export function opcionesParaClase(o: {
  planes: readonly PlanTarifa[]; tipoClaseId: string | null; precioPuntualSesion?: number | null;
  plazasLibres?: number | null; suscripciones?: readonly SuscripcionViva[]; hoy?: string;
}): OpcionesDeClase & { cuota?: OpcionDeClase } {
  const base = opcionesDeClase(o);
  if (base.precioEspecial || desdeImporte(base.opciones) != null) return base;
  if (typeof o.plazasLibres === 'number' && o.plazasLibres <= 0) return base;
  const planes = sinCuotasRechazadas(o.planes, o.suscripciones ?? [], o.hoy ?? '');
  const conCuotas = opcionesDeClase({ ...o, planes, conCuotas: true });
  const cuota = conCuotas.opciones.find((x) => x.tipo === 'cuota' && !x.noPagable);
  return cuota ? { ...conCuotas, cuota } : base;
}

/**
 * La deuda que hay que contarle mirando ESTA clase. Si la cuota que debe la cubre, esa. Si no la cubre pero la única
 * forma de venir sería otra cuota, también: con un recibo pendiente no se le cobra ninguna, y «no se vende nada» sería
 * falso (I-018). Con clase suelta o bono a la venta, o sin cuota que la cubra, no hay nada que explicar.
 */
export function cuotaSinPagarDeLaClase(
  pagos: readonly Pago[], bonos: readonly Bono[], hoy: string,
  clase: Pick<Clase, 'tipoClaseId' | 'precioPuntual'> & { plazasLibres?: number },
  planes: readonly PlanTarifa[],
): CuotaSinPagar | null {
  const suya = cuotaSinPagar(pagos, bonos, hoy, clase.tipoClaseId);
  if (suya) return suya;
  const otra = cuotaSinPagar(pagos, bonos, hoy);
  if (!otra) return null;
  const soloConCuota = !!opcionesParaClase({
    planes, tipoClaseId: clase.tipoClaseId, precioPuntualSesion: clase.precioPuntual, plazasLibres: clase.plazasLibres,
  }).cuota;
  return soloConCuota ? { ...otra, noCubre: true } : null;
}

/**
 * La misma frase en la hoja, la ficha y la tienda. `conPago`: dice dónde se paga (la hoja no, lleva su botón), y solo si
 * es ella quien lo paga. Sin prometer que pagando entre en una clase que esa cuota no cubre.
 */
export function textoCuotaSinPagar(c: CuotaSinPagar, { conPago = false }: { conPago?: boolean } = {}): string {
  return [
    `Tu ${c.nombre} está sin pagar (${euros(c.importe)})${c.noCubre
      ? ' y no cubre esta clase. Con un recibo pendiente no puedes contratar otra cuota.'
      : '. Hasta que se pague no puedes reservar con ella.'}`,
    c.pagaElla ? (conPago ? 'Puedes pagarlo en Pagos.' : null) : c.aviso,
    c.noCubre ? 'Para venir a esta clase, habla con el estudio.' : null,
  ].filter(Boolean).join(' ');
}

/**
 * `null` si no aplica: la clase no trae el ajuste de «exigir plan» (payload
 * viejo) — entonces se reserva como siempre y decide el servidor.
 */
export function sinBonoDeClase(
  clase: Pick<Clase, 'tipoClaseId' | 'precioPuntual' | 'exigePlan'> & { plazasLibres?: number },
  planes: readonly PlanTarifa[] | null | undefined,
  pagosOnline: boolean,
  /** Sus suscripciones y el día de hoy: para no ofrecer una cuota que el cobro rechazaría. */
  suya?: { suscripciones: readonly SuscripcionViva[]; hoy: string },
): SinBonoDeClase | null {
  if (clase.exigePlan == null) return null;
  const lista = planes ?? [];
  const opciones = opcionesParaClase({
    planes: lista, tipoClaseId: clase.tipoClaseId, precioPuntualSesion: clase.precioPuntual,
    plazasLibres: clase.plazasLibres, ...suya,
  });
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
