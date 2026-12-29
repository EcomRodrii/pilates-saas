// ─────────────────────────────────────────────────────────────────────────────
// Cambiar de cuota a una más cara cobrando la diferencia: las REGLAS.
//
// La ruta (`app/api/suscripciones/cambiar-con-diferencia`) lee y escribe; aquí
// está lo que DECIDE, para poder probarlo sin base de datos. Nada de lo que
// manda el navegador se da por bueno: el importe se RECALCULA con
// `diferenciaCambioPlan` y el que trae la petición solo sirve para comprobar que
// la persona confirmó el mismo que el servidor calcula ahora (si pasó la
// medianoche entre la vista previa y el «confirmar», la cifra cambia y se le
// enseña la nueva antes de cobrar nada).
//
// Qué hace el cambio (lo ejecuta `cambiar_cuota_con_diferencia`, todo o nada):
//   · la cuota nueva HEREDA la fecha de renovación: el siguiente cobro, por el
//     plan nuevo entero, llega el mismo día de siempre;
//   · el recibo de la diferencia nace PENDIENTE y se cobra por los caminos de
//     siempre (tarjeta guardada o «marcar cobrado»);
//   · bajar a un plan más barato NO pasa por aquí: sin cobro ni reembolso.
// ─────────────────────────────────────────────────────────────────────────────

import { asignableEnPanel } from '../planes/asignable.ts';
import { diferenciaCambioPlan, aCentimos, type DiferenciaCambioPlan } from './prorrateo.ts';
import { mesesDeCiclo } from '../bono-logic.ts';
import type { PlanTarifa } from '../types.ts';

export interface CuotaDelCambio {
  id: string;
  socioId: string | null;
  estado: string;
  fechaFin: string | null;
  planId: string | null;
  /** Cuota gestionada por Stripe: no se cambia desde aquí (Stripe seguiría cobrando la vieja). */
  stripeSubscriptionId?: string | null;
  /** Baja programada (a fin de periodo, o con preaviso fuera de plazo: `baja_efectiva_en`). */
  bajaAlVencer?: boolean | null;
  bajaEfectivaEn?: string | null;
  /** Cuota regalada (`suscripciones.es_cortesia`): su ciclo no está pagado y no cuenta como primer plan. */
  esCortesia?: boolean | null;
}

export interface PlanDelCambio {
  inicioServicio?: string | null;
  id: string;
  nombre: string;
  tipo: string;
  precio: number;
  activo: boolean;
  ventaInterna?: boolean;
  archivadoEn?: string | null;
  periodicidadMeses?: number | null;
  /** Cuota con sesiones repartidas por actividad: su saldo se cuenta por cuota (`reservas.cuota_suscripcion_id`). */
  conReparto?: boolean;
}

export type PlanDeCambio =
  | { ok: true; diferencia: DiferenciaCambioPlan; importe: number; concepto: string }
  | { ok: false; status: 400 | 404 | 409; error: string; codigo: string; importe?: number };

/**
 * ¿Se puede cambiar esta cuota a este plan cobrando la diferencia, y cuánto?
 * `recibosSinCobrar`: la cuota actual tiene recibos pendientes (la diferencia
 * parte de que el ciclo en curso está pagado).
 */
export function planificarCambioConDiferencia(e: EntradaCambioConDiferencia & {
  /** Lo que la persona vio y confirmó, en euros. */
  importeConfirmado: number;
}): PlanDeCambio {
  const decision = evaluarCambioConDiferencia(e);
  if (decision.ok && aCentimos(e.importeConfirmado) !== aCentimos(decision.importe)) {
    return {
      ok: false, status: 409, codigo: 'IMPORTE_CAMBIADO', importe: decision.importe,
      error: 'El importe ha cambiado desde que lo viste. Revísalo y vuelve a confirmar.',
    };
  }
  return decision;
}

export interface EntradaCambioConDiferencia {
  cuota: CuotaDelCambio | null;
  planActual: PlanDelCambio | null;
  planNuevo: PlanDelCambio | null;
  socioId: string;
  recibosSinCobrar: boolean;
  hoyISO: string;
}

/**
 * Lo mismo que `planificarCambioConDiferencia` sin la comprobación del importe confirmado: es lo que usa la
 * simulación (`lib/membresias/simular-servidor.ts`), y la ejecución pasa por aquí antes de comparar.
 */
export function evaluarCambioConDiferencia(e: EntradaCambioConDiferencia): PlanDeCambio {
  const { cuota, planActual, planNuevo } = e;
  if (!cuota || cuota.socioId !== e.socioId) {
    return { ok: false, status: 404, codigo: 'CUOTA_NO_ENCONTRADA', error: 'No se encuentra la cuota de este cliente.' };
  }
  if (cuota.estado !== 'ACTIVA') {
    return { ok: false, status: 409, codigo: 'CUOTA_NO_ACTIVA', error: 'Esa cuota ya no está activa (puede que el cambio ya se haya hecho). Recarga la ficha.' };
  }
  if (cuota.stripeSubscriptionId) {
    return { ok: false, status: 409, codigo: 'CUOTA_EN_STRIPE', error: 'Esta cuota la gestiona Stripe: cámbiala desde su suscripción.' };
  }
  if (cuota.esCortesia) {
    return {
      ok: false, status: 409, codigo: 'CUOTA_DE_CORTESIA',
      error: 'Es una cuota de cortesía: no hay periodo pagado que aprovechar. Empieza un ciclo nuevo hoy con el plan de pago (y su matrícula, si es el primero).',
    };
  }
  if (!planActual || planActual.tipo !== 'MENSUAL') {
    return { ok: false, status: 409, codigo: 'NO_ES_CUOTA', error: 'Solo se cobra la diferencia al cambiar de una cuota mensual a otra.' };
  }
  // Lo mismo que exige `cambiar_cuota_con_diferencia` (plan del estudio, activo, MENSUAL de 1 mes): si no, la RPC
  // lo rechaza siempre y la simulación no puede prometerlo.
  if (!planNuevo || !asignableEnPanel(planNuevo) || planNuevo.tipo !== 'MENSUAL' || (planNuevo.periodicidadMeses ?? 1) !== 1) {
    return { ok: false, status: 404, codigo: 'PLAN_NO_VALIDO', error: 'El plan nuevo no existe, no está a la venta o no es una cuota.' };
  }
  if (planNuevo.id === planActual.id) {
    return { ok: false, status: 409, codigo: 'MISMO_PLAN', error: 'Ya tiene ese plan.' };
  }
  // Con sesiones repartidas por actividad el saldo se cuenta por cuota
  // (`reservas.cuota_suscripcion_id`): la cuota nueva empezaría con el contador a
  // cero a mitad de ciclo y regalaría las sesiones ya gastadas. Mismo criterio que
  // `planificarCambioAlRenovar`.
  if (planActual.conReparto || planNuevo.conReparto) {
    return { ok: false, status: 409, codigo: 'CUOTA_CON_REPARTO', error: 'Con sesiones repartidas por actividad no se puede cobrar solo la diferencia: empieza un ciclo nuevo hoy.' };
  }
  if (e.recibosSinCobrar) {
    return {
      ok: false, status: 409, codigo: 'RECIBOS_SIN_COBRAR',
      error: 'Esta cuota tiene un recibo sin cobrar. Cóbralo o anúlalo antes de cambiarla cobrando la diferencia.',
    };
  }
  const diferencia = diferenciaCambioPlan({
    precioActual: planActual.precio,
    precioNuevo: planNuevo.precio,
    fechaFin: cuota.fechaFin,
    mesesCicloActual: mesesDeCiclo({ periodicidadMeses: planActual.periodicidadMeses as PlanTarifa['periodicidadMeses'] }),
    mesesCicloNuevo: mesesDeCiclo({ periodicidadMeses: planNuevo.periodicidadMeses as PlanTarifa['periodicidadMeses'] }),
    hoyISO: e.hoyISO,
  });
  if (!diferencia.aplica) {
    return { ok: false, status: 409, codigo: 'SIN_DIFERENCIA', error: diferencia.motivoNo ?? 'No hay diferencia que cobrar.' };
  }
  return {
    ok: true, diferencia, importe: diferencia.importe,
    concepto: `Cambio de plan — ${planActual.nombre} → ${planNuevo.nombre} · diferencia proporcional ${diferencia.texto}`,
  };
}

// ── Cambiar de cuota SIN volver a cobrar el periodo ya pagado ────────────────
//
// «El precio nuevo se cobra al renovar». Sin esto, cambiar de cuota a mitad de
// ciclo (con el cobro proporcional apagado, o al bajar a una más barata) daba de
// baja la cuota ya pagada y cobraba la nueva ENTERA desde hoy: el trozo de mes que
// se solapa se pagaba dos veces. Aquí la cuota nueva HEREDA la fecha de
// renovación de la antigua y no se crea ningún recibo; el cron de renovaciones
// cobra el plan nuevo el día de siempre. Vale para subir y para bajar: qué hacer
// con la diferencia lo decide el estudio en cada cambio (cobrarla, si tiene el
// ajuste proporcional; no cobrarla, esto; o empezar un ciclo nuevo hoy).
//
// Lo ejecuta `cambiar_cuota_al_renovar` (todo o nada, idempotente) y la REVALIDA
// bajo candado: esto solo decide con lo leído y da los mensajes.

export type PlanDeCambioAlRenovar =
  | { ok: true; fechaRenovacion: string }
  | { ok: false; status: 404 | 409; error: string; codigo: string };

export function planificarCambioAlRenovar(e: {
  cuota: CuotaDelCambio | null;
  planActual: PlanDelCambio | null;
  planNuevo: PlanDelCambio | null;
  socioId: string;
  recibosSinCobrar: boolean;
  hoyISO: string;
}): PlanDeCambioAlRenovar {
  const { cuota, planActual, planNuevo } = e;
  if (!cuota || cuota.socioId !== e.socioId) {
    return { ok: false, status: 404, codigo: 'CUOTA_NO_ENCONTRADA', error: 'No se encuentra la cuota de este cliente.' };
  }
  if (cuota.estado !== 'ACTIVA') {
    return { ok: false, status: 409, codigo: 'CUOTA_NO_ACTIVA', error: 'Esa cuota ya no está activa (puede que el cambio ya se haya hecho). Recarga la ficha.' };
  }
  if (cuota.stripeSubscriptionId) {
    return { ok: false, status: 409, codigo: 'CUOTA_EN_STRIPE', error: 'Esta cuota la gestiona Stripe: cámbiala desde su suscripción.' };
  }
  if (cuota.esCortesia) {
    return {
      ok: false, status: 409, codigo: 'CUOTA_DE_CORTESIA',
      error: 'Es una cuota de cortesía: no hay periodo pagado que aprovechar. Empieza un ciclo nuevo hoy con el plan de pago (y su matrícula, si es el primero).',
    };
  }
  if (!planActual || planActual.tipo !== 'MENSUAL') {
    return { ok: false, status: 409, codigo: 'NO_ES_CUOTA', error: 'Solo se mantiene la fecha de renovación al cambiar de una cuota a otra.' };
  }
  // Mismas cuotas que acepta el cambio cobrando la diferencia: el cron de
  // renovaciones solo sabe renovar ciclos de un mes.
  if (!planNuevo || !asignableEnPanel(planNuevo) || planNuevo.tipo !== 'MENSUAL' || (planNuevo.periodicidadMeses ?? 1) !== 1) {
    return { ok: false, status: 404, codigo: 'PLAN_NO_VALIDO', error: 'El plan nuevo no existe, no está a la venta o no es una cuota mensual.' };
  }
  if (planNuevo.id === planActual.id) {
    return { ok: false, status: 409, codigo: 'MISMO_PLAN', error: 'Ya tiene ese plan.' };
  }
  // Una subida al renovar se cobraría sin el aviso previo de subida de precio (el cron
  // lo busca en el último cobro de ESA cuota, y la nueva no tiene). Para subir: cobrar
  // la diferencia o empezar un ciclo nuevo.
  if (planNuevo.precio > planActual.precio) {
    return { ok: false, status: 409, codigo: 'SUBIDA_AL_RENOVAR', error: 'Para pasar a una cuota más cara, cobra la diferencia o empieza un ciclo nuevo hoy.' };
  }
  // El saldo de una cuota con sesiones repartidas se cuenta por cuota: la nueva empezaría
  // el mismo periodo con el cupo entero.
  if (planActual.conReparto || planNuevo.conReparto) {
    return { ok: false, status: 409, codigo: 'CUOTA_CON_REPARTO', error: 'Con sesiones repartidas por actividad no se puede mantener el periodo: empieza un ciclo nuevo hoy.' };
  }
  // La cuota nueva no hereda la baja: renovaría y la baja se perdería.
  if (cuota.bajaAlVencer || cuota.bajaEfectivaEn) {
    return { ok: false, status: 409, codigo: 'BAJA_PROGRAMADA', error: 'Tiene la baja programada: quítala antes de cambiarle la cuota.' };
  }
  const fin = cuota.fechaFin?.slice(0, 10) ?? null;
  // Sin fecha, o ya vencida, no hay periodo pagado que respetar: es un alta normal.
  if (!fin || fin < e.hoyISO) {
    return { ok: false, status: 409, codigo: 'CICLO_VENCIDO', error: 'Su cuota no tiene un periodo en curso: asígnale el plan nuevo empezando hoy.' };
  }
  // Heredar el periodo da por hecho que está pagado. Con un recibo sin cobrar,
  // cancelar la antigua le aplicaría la política de recibos al cancelar.
  if (e.recibosSinCobrar) {
    return {
      ok: false, status: 409, codigo: 'RECIBOS_SIN_COBRAR',
      error: 'Esta cuota tiene un recibo sin cobrar. Cóbralo o anúlalo antes de cambiarla manteniendo la fecha de renovación.',
    };
  }
  return { ok: true, fechaRenovacion: fin };
}
