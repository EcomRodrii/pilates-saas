// ─────────────────────────────────────────────────────────────────────────────
// Lo que LEEN los dos cambios de cuota (`cambiar-con-diferencia` y
// `cambiar-al-renovar`) antes de decidir con `cambio-cuota.ts`.
//
// Vive aparte para que la ejecución y la simulación (`lib/membresias/simular-servidor.ts`)
// lean exactamente lo mismo: si la simulación leyera por su cuenta, podría
// prometer un importe o una fecha que la ejecución no daría.
//
// ⚠️ Cliente service-role: la RLS no filtra. Todo va acotado al `studioId` de la sesión.
// ─────────────────────────────────────────────────────────────────────────────

import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
import type { CuotaDelCambio, PlanDelCambio } from './cambio-cuota.ts';

/** Recibos que impiden cobrar la diferencia (el ciclo en curso se da por pagado). */
export const SIN_COBRAR_DIFERENCIA = ['PENDIENTE', 'EN_CURSO', 'FALLIDO'] as const;
/** Al renovar también cuenta una devolución: heredar el periodo da por hecho que está pagado. */
export const SIN_COBRAR_AL_RENOVAR = ['PENDIENTE', 'EN_CURSO', 'FALLIDO', 'DEVUELTO'] as const;

export interface LecturaCambio {
  cuota: CuotaDelCambio | null;
  planActual: PlanDelCambio | null;
  planNuevo: PlanDelCambio | null;
  recibosSinCobrar: boolean;
  /** `fecha_fin` tal cual se leyó: `cambiar_cuota_al_renovar` la revalida bajo candado. */
  fechaFin: string | null;
}

export type ResultadoLectura =
  | { ok: true; lectura: LecturaCambio }
  | { ok: false; paso: 'cuota' | 'planes'; mensaje: string };

export async function leerCambioDeCuota(
  admin: SupabaseClient,
  studioId: string,
  p: { suscripcionActualId: string; planNuevoId: string },
  estadosSinCobrar: readonly string[],
  etiqueta: string,
): Promise<ResultadoLectura> {
  const { data: cuota, error: errCuota } = await admin.from('suscripciones')
    .select('id, socio_id, estado, fecha_fin, plan_id, stripe_subscription_id, baja_al_vencer, baja_efectiva_en, es_cortesia')
    .eq('id', p.suscripcionActualId).eq('studio_id', studioId).maybeSingle();
  if (errCuota) {
    Sentry.captureException(new Error(`[${etiqueta}] cuota: ${errCuota.message}`), { tags: { area: 'cobros' } });
    return { ok: false, paso: 'cuota', mensaje: errCuota.message };
  }

  const idsPlanes = [p.planNuevoId, ...(cuota?.plan_id ? [cuota.plan_id as string] : [])];
  const [{ data: planes, error: errPlanes }, { data: sinCobrar, error: errRecibos }] = await Promise.all([
    admin.from('planes_tarifa').select('*')
      .eq('studio_id', studioId).in('id', idsPlanes),
    admin.from('recibos').select('id')
      .eq('studio_id', studioId).eq('suscripcion_id', p.suscripcionActualId)
      .in('estado', [...estadosSinCobrar]).limit(1),
  ]);
  if (errPlanes || errRecibos) {
    const mensaje = (errPlanes ?? errRecibos)?.message ?? 'lectura';
    Sentry.captureException(new Error(`[${etiqueta}] lectura: ${mensaje}`), { tags: { area: 'cobros' } });
    return { ok: false, paso: 'planes', mensaje };
  }
  const plan = (id: string | null | undefined): PlanDelCambio | null => {
    const x = (planes ?? []).find(f => f.id === id);
    return x ? {
      id: x.id as string, nombre: x.nombre as string, tipo: x.tipo as string, precio: Number(x.precio),
      activo: Boolean(x.activo), ventaInterna: x.venta_interna === true, archivadoEn: (x.archivado_en as string | null) ?? null, periodicidadMeses: (x.periodicidad_meses as number | null) ?? null,
      conReparto: x.reparto_sesiones != null, inicioServicio: (x.inicio_servicio as string | null) ?? null,
    } : null;
  };

  return {
    ok: true,
    lectura: {
      cuota: cuota ? {
        id: cuota.id as string, socioId: (cuota.socio_id as string | null) ?? null, estado: cuota.estado as string,
        fechaFin: (cuota.fecha_fin as string | null) ?? null, planId: (cuota.plan_id as string | null) ?? null,
        stripeSubscriptionId: (cuota.stripe_subscription_id as string | null) ?? null,
        esCortesia: (cuota.es_cortesia as boolean | null) ?? null,
        bajaAlVencer: (cuota.baja_al_vencer as boolean | null) ?? null,
        bajaEfectivaEn: (cuota.baja_efectiva_en as string | null) ?? null,
      } : null,
      planActual: plan(cuota?.plan_id as string | null),
      planNuevo: plan(p.planNuevoId),
      recibosSinCobrar: (sinCobrar ?? []).length > 0,
      fechaFin: (cuota?.fecha_fin as string | null) ?? null,
    },
  };
}
