// Falla del todo la diferencia de un cambio de plan: la base devuelve a la clienta a su plan anterior
// (`volver_al_plan_anterior`). Aquí solo se decide qué hace el flujo de impago con la respuesta. Puro salvo la llamada.
import * as Sentry from '@sentry/nextjs';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { StripeDelEstudio } from '../cobros/antes-de-cobrar-a-mano-servidor.ts';
import { estadoDeSesionGuardada, soltarSesionCaducada } from './sesion-caducada.ts';

export type VueltaDePlan =
  /** Ya está en su plan anterior: no se cancela ninguna cuota. */
  | { que: 'vuelto'; reservas: string[]; sobreCupo: boolean }
  /** No hay nada pagado que proteger (o la base aún no tiene la función): el impago de siempre. */
  | { que: 'impago_normal'; terminado?: true }
  /** Hay un cobro que todavía puede entrar: no se toca nada y la pasada diaria vuelve a mirarlo. */
  | { que: 'esperar' }
  /** No se ha podido deshacer: no se cancela nada y lo mira una persona. */
  | { que: 'revisar'; motivo: string };

export const esReciboDeDiferencia = (reciboId: string): boolean => reciboId.startsWith('rec-camb-');

export interface Dependencias {
  prepararStripe?: () => Promise<StripeDelEstudio>;
  /** Suelta el cobro del datáfono/Bizum del mostrador SOLO si ya no puede cobrar (nunca cancela uno que espera). */
  soltarMostrador?: (p: { referencia: string; checkoutSessionId: string | null }) => Promise<void>;
  cancelarReserva?: (reservaId: string) => Promise<{ error: string } | object>;
  avisarSobreCupo?: () => Promise<void>;
}

const MARCAS = 'checkout_session_id, cobro_mostrador_pi, cobro_mostrador_checkout_session_id, cobro_off_session_clave, stripe_payment_intent_id';
type Marcas = Record<
  'checkout_session_id' | 'cobro_mostrador_pi' | 'cobro_mostrador_checkout_session_id' | 'cobro_off_session_clave' | 'stripe_payment_intent_id',
  string | null>;

/**
 * ¿Queda algún cobro que TODAVÍA pueda entrar? Se pregunta por cada marca del recibo y solo se suelta lo que ya no puede
 * cobrar. Nada se cancela ni se caduca desde aquí. Ante la duda, sigue vivo.
 */
export async function hayCobroVivo(
  admin: SupabaseClient, p: { studioId: string; reciboId: string }, deps: Dependencias = {},
): Promise<boolean> {
  const leer = async () => (await admin.from('recibos').select(MARCAS)
    .eq('id', p.reciboId).eq('studio_id', p.studioId).maybeSingle()).data as Marcas | null;
  let fila = await leer();
  if (!fila || fila.cobro_off_session_clave) return true;
  const preparar = async () => deps.prepararStripe
    ? deps.prepararStripe()
    : (await import('../cobros/antes-de-cobrar-a-mano-servidor.ts')).preparadorDeStripe(admin, p.studioId)();
  if (fila.cobro_mostrador_pi) {
    const referencia = fila.cobro_mostrador_pi;
    const checkoutSessionId = fila.cobro_mostrador_checkout_session_id;
    if (deps.soltarMostrador) await deps.soltarMostrador({ referencia, checkoutSessionId });
    else {
      const { soltarCobroDeMostradorDelRecibo } = await import('../cobros/antes-de-cobrar-a-mano-servidor.ts');
      await soltarCobroDeMostradorDelRecibo(admin, { ...p, referencia, checkoutSessionId }, preparar,
        { cancelarPendienteTrasMs: Number.MAX_SAFE_INTEGER });
    }
    fila = await leer();
    if (!fila || fila.cobro_mostrador_pi || fila.cobro_off_session_clave) return true;
  }
  const { checkout_session_id: sesionId, stripe_payment_intent_id: intento } = fila;
  if (!sesionId && !intento) return false;
  const s = await preparar();
  if (s.tipo !== 'listo') return true;
  const opciones = { stripeAccount: s.cuenta };
  if (sesionId) {
    let sesion: { status: string | null } | null = null;
    let fallo: unknown = null;
    try { sesion = await s.stripe.checkout.sessions.retrieve(sesionId, undefined, opciones); } catch (e) { fallo = e; }
    if (estadoDeSesionGuardada(sesion, fallo) !== 'caducada') return true;
    if (await soltarSesionCaducada(admin, { ...p, sesionId }) === 'error') return true;
  }
  if (intento) {
    try {
      const { status } = await s.stripe.paymentIntents.retrieve(intento, undefined, opciones);
      if (status !== 'canceled' && status !== 'requires_payment_method') return true;
    } catch (e) {
      if ((e as { code?: string } | null)?.code !== 'resource_missing') return true;
    }
  }
  return false;
}

export async function volverAlPlanAnterior(
  admin: SupabaseClient, p: { studioId: string; reciboId: string }, deps: Dependencias = {},
): Promise<VueltaDePlan> {
  try {
    if (await hayCobroVivo(admin, p, deps)) return { que: 'esperar' };
  } catch {
    return { que: 'esperar' };
  }
  const { data, error } = await admin.rpc('volver_al_plan_anterior', { p_studio_id: p.studioId, p_recibo_id: p.reciboId });
  if (error) {
    // La función aún no existe en la base: el código puede llegar antes que la migración.
    if (error.code === 'PGRST202' || error.code === '42883') return { que: 'impago_normal' };
    return { que: 'revisar', motivo: error.message };
  }
  const r = data as { vuelto?: boolean; motivo?: string; reservas?: string[]; sobre_cupo?: boolean } | null;
  if (r?.vuelto) return { que: 'vuelto', reservas: r.reservas ?? [], sobreCupo: r.sobre_cupo === true };
  if (r?.motivo === 'periodo_terminado') return { que: 'impago_normal', terminado: true };
  if (r?.motivo === 'cobro_en_curso') return { que: 'esperar' };
  return { que: 'revisar', motivo: r?.motivo ?? 'sin respuesta' };
}

/** La vuelta atrás y lo que arrastra: el aviso de sobrecupo y cancelar solo las reservas de ESA persona que devuelve la base. */
export async function aplicarVueltaDePlan(
  admin: SupabaseClient, p: { studioId: string; reciboId: string }, deps: Dependencias = {},
): Promise<VueltaDePlan> {
  const vuelta = await volverAlPlanAnterior(admin, p, deps);
  if (vuelta.que !== 'vuelto') return vuelta;
  if (vuelta.sobreCupo) {
    if (deps.avisarSobreCupo) await deps.avisarSobreCupo();
    else await (await import('../notifications/emit.ts')).emitirCupoSuperado(admin, p);
  }
  if (!vuelta.reservas.length) return vuelta;
  const cancelar = deps.cancelarReserva ?? (async (reservaId: string) => {
    const { ejecutarCancelacionReserva } = await import('@/lib/db/supabase-data-admin');
    return ejecutarCancelacionReserva(admin, {
      studioId: p.studioId, reservaId, socioId: null, omitirPenalizacion: true,
      otorgarRecuperacionPlazaFija: false, motivoAviso: 'cambio_sin_pago',
    });
  });
  for (const reservaId of vuelta.reservas) {
    const r = await cancelar(reservaId);
    if ('error' in r) {
      Sentry.captureException(new Error(`Reserva sin cancelar al volver al plan anterior: ${r.error}`), {
        level: 'warning', tags: { area: 'cobros', tipo: 'dunning' }, extra: { reciboId: p.reciboId, reservaId },
      });
    }
  }
  return vuelta;
}

/** Pasada diaria: las diferencias fallidas que se quedaron esperando a un cobro abierto. */
export async function reintentarVueltasPendientes(
  admin: SupabaseClient, studioId: string, deps: Dependencias = {},
): Promise<void> {
  const { data: filas, error } = await admin.from('recibos').select('id')
    .eq('studio_id', studioId).eq('estado', 'FALLIDO').is('proximo_reintento', null)
    .like('id', 'rec-camb-%').order('id').limit(25);
  if (error) {
    Sentry.captureMessage('[cobros] no se pudieron leer las diferencias fallidas', {
      level: 'warning', tags: { area: 'cobros', tipo: 'dunning' }, extra: { studioId, error: error.message },
    });
    return;
  }
  for (const { id: reciboId } of (filas ?? []) as { id: string }[]) {
    try {
      const vuelta = await aplicarVueltaDePlan(admin, { studioId, reciboId }, deps);
      // El periodo pagado terminó mientras se esperaba: ya no hay nada que proteger.
      if (vuelta.que === 'impago_normal' && vuelta.terminado) {
        const { error: e } = await admin.from('suscripciones').update({ estado: 'CANCELADA' })
          .eq('id', `sus-camb-${reciboId.slice('rec-camb-'.length)}`).eq('studio_id', studioId).eq('estado', 'ACTIVA');
        if (e) throw new Error(e.message);
      }
    } catch (e) {
      Sentry.captureException(e instanceof Error ? e : new Error('vuelta de plan pendiente'), {
        level: 'warning', tags: { area: 'cobros', tipo: 'dunning' }, extra: { studioId, reciboId },
      });
    }
  }
}
