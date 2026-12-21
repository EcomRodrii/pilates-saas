// ─────────────────────────────────────────────────────────────────────────────
// `simular` (§4 del contrato motor ↔ panel) para cambio, baja y pausa: LEE con las
// mismas funciones que la ejecución y rellena la forma de `simulacion.ts`.
//
// SOLO LECTURA: aquí no hay ni un insert, update, rpc que escriba, cobro ni aviso.
// Las únicas RPC son `baja_preaviso_evaluar` (STABLE, la misma cuenta que hace
// `baja_preaviso_programar`) y ninguna otra. `supabase/tests/membresias-simular-ruta.test.ts`
// comprueba que simular no cambia ninguna fila.
//
// Lo exponen las rutas de cada acción con `simular: true` (no hay una ruta propia):
// `cambiar-con-diferencia`, `cambiar-al-renovar`, `baja-preaviso` y `socios/[id]/pausa`.
// Cada una aplica antes SU permiso y SU límite, los mismos que para ejecutar.
//
// ⚠️ Cliente service-role: la RLS no filtra. Todo va acotado al `studioId` de la sesión.
// ─────────────────────────────────────────────────────────────────────────────

import type { SupabaseClient } from '@supabase/supabase-js';
import { evaluarCambioConDiferencia, planificarCambioAlRenovar } from '../billing/cambio-cuota.ts';
import { leerCambioDeCuota, SIN_COBRAR_AL_RENOVAR, SIN_COBRAR_DIFERENCIA } from '../billing/cambio-cuota-servidor.ts';
import { puedeProgramarBaja } from '../billing/baja-al-vencer.ts';
import { reservasRespectoDeLaPausa } from '../pausas/servidor.ts';
import {
  simulacionBajaConPreaviso, simulacionBajaSinPreaviso, simulacionCambioAlRenovar, simulacionCambioConDiferencia,
  simulacionPausa, type FilaBajaPreaviso, type ReciboPendiente, type RenovacionAlineada, type Simulacion,
} from './simulacion.ts';

export type ResultadoSimular =
  | { ok: true; simulacion: Simulacion }
  | { ok: false; status: 404 | 500; error: string };

const FALLO_LECTURA: ResultadoSimular = { ok: false, status: 500, error: 'No se ha podido simular. Inténtalo otra vez.' };

// ── Cómo renueva el estudio ──────────────────────────────────────────────────

/**
 * Los mismos ajustes que lee la renovación (`ajustesAlineacion`, lib/inngest/renovaciones.ts): con «cobrar el
 * día 1» en modo PROPORCIONAL la renovación puede cobrar una parte o alargar sin cobro. A diferencia de la
 * renovación (que ante un fallo de lectura cobra como siempre), la simulación no supone: `null` = no se sabe.
 */
async function leerRenovacionAlineada(admin: SupabaseClient, studioId: string): Promise<RenovacionAlineada> {
  const { data, error } = await admin.from('studios').select('cobro_dia_1_activo, cobro_dia_1_modo').eq('id', studioId).maybeSingle();
  if (error || !data) return null;
  if (data.cobro_dia_1_activo !== true) return false;
  return data.cobro_dia_1_modo === 'PROPORCIONAL';
}

// ── Cambio ───────────────────────────────────────────────────────────────────

export async function simularCambio(
  admin: SupabaseClient,
  studioId: string,
  p: { socioId: string; suscripcionActualId: string; planNuevoId: string; cuando: 'ahora' | 'al_renovar'; hoy: string },
): Promise<ResultadoSimular> {
  if (p.cuando === 'ahora') {
    // La misma puerta que la ejecución: sin el ajuste del estudio no se cobra la diferencia.
    const { data: ajuste, error } = await admin.from('studios').select('cobro_proporcional_alta_activo').eq('id', studioId).maybeSingle();
    if (error) return FALLO_LECTURA;
    if (ajuste?.cobro_proporcional_alta_activo !== true) {
      return { ok: true, simulacion: simulacionCambioConDiferencia({ decision: null, ajusteActivo: false, fechaFin: null, precioNuevo: null }) };
    }
  }
  const leido = await leerCambioDeCuota(
    admin, studioId, p, p.cuando === 'ahora' ? SIN_COBRAR_DIFERENCIA : SIN_COBRAR_AL_RENOVAR, `simular-cambio-${p.cuando}`,
  );
  if (!leido.ok) return FALLO_LECTURA;
  const l = leido.lectura;
  // Una cuota de otro estudio (o de otra clienta) no existe para esta sesión: 404, como la ejecución, sin decir nada de ella.
  if (!l.cuota || l.cuota.socioId !== p.socioId) return { ok: false, status: 404, error: 'No se encuentra la cuota de este cliente.' };
  const entrada = { cuota: l.cuota, planActual: l.planActual, planNuevo: l.planNuevo, socioId: p.socioId, recibosSinCobrar: l.recibosSinCobrar, hoyISO: p.hoy };
  const renovacionAlineada = await leerRenovacionAlineada(admin, studioId);
  if (p.cuando === 'ahora') {
    return {
      ok: true,
      simulacion: simulacionCambioConDiferencia({
        decision: evaluarCambioConDiferencia(entrada), ajusteActivo: true, fechaFin: l.fechaFin, precioNuevo: l.planNuevo?.precio ?? null,
        // Solo `baja_al_vencer` corta la renovación. Una baja con preaviso FUERA de plazo deja `baja_efectiva_en`
        // después del fin y `baja_al_vencer = false`: aún se cobra una renovación más (baja_preaviso_programar).
        sinMasCobros: !!l.cuota.bajaAlVencer, bajaEfectivaEn: l.cuota.bajaEfectivaEn ?? null, renovacionAlineada,
      }),
    };
  }
  return {
    ok: true,
    simulacion: simulacionCambioAlRenovar({ decision: planificarCambioAlRenovar(entrada), precioNuevo: l.planNuevo?.precio ?? null, renovacionAlineada }),
  };
}

// ── Recibos pendientes (baja y pausa) ────────────────────────────────────────

/** Los mismos campos que `dbRecibosPendientesDeCuota` (lo que la ventana de cancelar ya enseña). */
async function recibosPendientes(admin: SupabaseClient, studioId: string, suscripcionIds: readonly string[]): Promise<ReciboPendiente[] | null> {
  if (suscripcionIds.length === 0) return [];
  const { data, error } = await admin.from('recibos')
    .select('id, importe, proximo_reintento, stripe_payment_intent_id, checkout_session_id, cobro_mostrador_pi')
    .eq('studio_id', studioId).in('suscripcion_id', [...suscripcionIds]).eq('estado', 'PENDIENTE');
  if (error) return null;
  return (data ?? []).map(r => ({
    id: r.id as string,
    importe: Number(r.importe) || 0,
    conReintento: r.proximo_reintento != null,
    pagoEnMarcha: r.stripe_payment_intent_id != null || r.checkout_session_id != null || r.cobro_mostrador_pi != null,
  }));
}

// ── Baja ─────────────────────────────────────────────────────────────────────

export async function simularBaja(
  admin: SupabaseClient,
  studioId: string,
  p: { suscripcionId: string; cuando: 'ahora' | 'al_vencer'; hoy: string },
): Promise<ResultadoSimular> {
  const { data: sus, error } = await admin.from('suscripciones')
    .select('id, estado, fecha_fin, plan_id, stripe_subscription_id')
    .eq('id', p.suscripcionId).eq('studio_id', studioId).maybeSingle();
  if (error) return FALLO_LECTURA;
  if (!sus) return { ok: false, status: 404, error: 'Cuota no encontrada' };

  const [{ data: plan, error: ep }, { data: estudio, error: ee }, recibos] = await Promise.all([
    admin.from('planes_tarifa').select('tipo, precio, baja_preaviso_dias').eq('id', sus.plan_id as string).eq('studio_id', studioId).maybeSingle(),
    admin.from('studios').select('recibos_al_cancelar_cuota').eq('id', studioId).maybeSingle(),
    recibosPendientes(admin, studioId, [sus.id as string]),
  ]);
  if (ep || ee || recibos === null) return FALLO_LECTURA;
  const politica = (estudio?.recibos_al_cancelar_cuota as string | null) ?? null;

  // Con preaviso, la baja al vencer la cuenta la base (la misma función con la que se programa).
  if (p.cuando === 'al_vencer' && plan?.baja_preaviso_dias) {
    const { data, error: er } = await admin.rpc('baja_preaviso_evaluar', { p_studio_id: studioId, p_suscripcion_id: p.suscripcionId });
    if (er) return FALLO_LECTURA;
    const fila = (data as FilaBajaPreaviso[] | null)?.[0];
    if (fila?.aplica) {
      return {
        ok: true,
        simulacion: simulacionBajaConPreaviso({
          fila, precio: plan.precio == null ? null : Number(plan.precio), cobraStripe: sus.stripe_subscription_id != null, recibos, politica,
          renovacionAlineada: await leerRenovacionAlineada(admin, studioId),
        }),
      };
    }
  }
  const fechaFin = (sus.fecha_fin as string | null) ?? null;
  return {
    ok: true,
    simulacion: simulacionBajaSinPreaviso({
      cuando: p.cuando, estado: sus.estado as string, fechaFin,
      puedeProgramar: puedeProgramarBaja({ estado: sus.estado as string, fechaFin }, plan ? { tipo: plan.tipo as string } : null, p.hoy),
      hoy: p.hoy, recibos, politica,
    }),
  };
}

// ── Pausa ────────────────────────────────────────────────────────────────────

export async function simularPausa(
  admin: SupabaseClient,
  studioId: string,
  p: { socioId: string; modo: 'crear' | 'modificar'; desde: string; vuelveEl: string | null; conCuota: boolean },
): Promise<ResultadoSimular> {
  let reservas: Awaited<ReturnType<typeof reservasRespectoDeLaPausa>>;
  try {
    reservas = await reservasRespectoDeLaPausa(admin, { studioId, socioId: p.socioId, desde: p.desde, vuelveEl: p.vuelveEl });
  } catch {
    return FALLO_LECTURA;
  }
  const { data: cuotas, error } = await admin.from('suscripciones').select('id')
    .eq('studio_id', studioId).eq('socio_id', p.socioId).in('estado', ['ACTIVA', 'PAUSADA']);
  if (error) return FALLO_LECTURA;
  const recibos = await recibosPendientes(admin, studioId, (cuotas ?? []).map(c => c.id as string));
  if (recibos === null) return FALLO_LECTURA;
  return { ok: true, simulacion: simulacionPausa({ modo: p.modo, dentro: reservas.dentro, fuera: reservas.fuera, conCuota: p.conCuota, recibos }) };
}
