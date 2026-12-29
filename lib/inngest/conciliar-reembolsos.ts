// ─────────────────────────────────────────────────────────────────────────────
// I-5 · Red de seguridad para reembolsos y disputas no entregados por el
// webhook (el webhook responde 200 antes de procesar en `after()`; si esa
// llamada muere, Stripe no reintenta y nadie más lo sabe).
//
// Auditoría 17ª pasada (26-ago-2026), hallazgo P-1: este cron era un placebo.
// Dos bugs, los dos reales:
//   1. `stripe.charges.list(...)` SIN `{stripeAccount}` — los cobros de
//      socias son direct charges en cuentas CONECTADAS; a nivel de
//      plataforma esto no veía casi nada. Y filtraba por la fecha de
//      CREACIÓN del charge, no la del reembolso — un charge antiguo
//      reembolsado hoy quedaba fuera de la ventana.
//   2. Al encontrar algo, solo insertaba una fila en `webhook_reembolsos`
//      ("ya lo vi"): nunca marcaba el recibo DEVUELTO, nunca llamaba a
//      `registrarDevolucion`, nunca notificaba. Y como esa tabla solo la
//      escribía este mismo cron, la PRIMERA pasada dejaba la fila "vista"
//      para siempre sin haber aplicado nada.
//
// Arreglo: mismo patrón que `conciliar-cobros.ts` (iterar por estudio con
// `{stripeAccount}`) + la lógica de negocio REAL, compartida con el webhook
// vía `lib/billing/procesar-reembolso.ts` — nunca reimplementada aquí.
//
// `webhook_reembolsos`/`webhook_disputas` pasan a ser lo que su nombre
// sugiere: un registro de AUDITORÍA de lo que este cron recuperó (con
// `recibo_id`), no la fuente de idempotencia — esa la dan
// `.neq('estado','DEVUELTO')` sobre `recibos` y el UNIQUE de `devoluciones`
// por `referencia` (`registrarDevolucion` es idempotente de verdad: un
// reintento devuelve `null` sin duplicar nada).
//
// Alcance: refunds (total/parcial) y disputas creadas/cerradas (`lost` =
// chargeback real). `refund.failed`/`charge.refund.updated` (D-8, la
// devolución que falla DÍAS después) se deja fuera de este barrido a
// propósito — es un caso mucho más fino (requiere el charge fresco con
// `amount_refunded` ya decrementado, y decide si HAY que revertir un flip ya
// aplicado) y el propio webhook ya lo cubre en tiempo real; ampliar el
// alcance de este cron a eso es una mejora aparte, no bloqueante para cerrar
// P-1.
//
// Cadencia: cada 2h (mismo que ingresos), ventana de 24h hacia atrás — por
// la propia fecha del refund/dispute, no la del charge.
// ─────────────────────────────────────────────────────────────────────────────
import Stripe from 'stripe';
import * as Sentry from '@sentry/nextjs';
import { inngest } from './client';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { fetchAllRows } from '@/lib/supabase-data';
import { ORIGENES_CON_RECIBO, ORIGENES_POS, procesarChargeRefunded, procesarReembolsoVentaPos, procesarDisputeCreated, procesarDisputeClosed } from '@/lib/billing/procesar-reembolso';
import { esReciboDePagoOnline, reembolsoTotalDelCargo, reembolsosDelCargoConfirmados } from '@/lib/billing/revertir-compra-de-clase';
import { origenDeReembolso } from '@/lib/billing/registrar-devolucion';
import {
  ESTADOS_DISPUTA_CERRADA, ESTADOS_DISPUTA_SIN_RESCATE, clasificarReciboConDisputa, referenciasChargebackPorComprobar,
  type ReciboConDisputa,
} from '@/lib/billing/disputas-por-conciliar';
import type { SupabaseClient } from '@supabase/supabase-js';

const VENTANA_HORAS = 24;

// Techo defensivo del autopaginado, mismo criterio que `conciliar-cobros.ts`:
// no es el límite de trabajo esperado (un estudio no tiene cientos de
// reembolsos en 24h), es el freno para que un filtro roto no deje el barrido
// girando sobre miles de páginas en silencio.
const TECHO = 500;

export const conciliarReembolsos = inngest.createFunction(
  // cada 2 horas
  { id: 'conciliar-reembolsos-disputas', retries: 0, triggers: [{ cron: '0 */2 * * *' }] },
  async () => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      Sentry.captureMessage('[conciliar-reembolsos] service role no configurada', 'error');
      return { error: 'No service role' };
    }

    const apiKey = process.env.STRIPE_SECRET_KEY;
    if (!apiKey || apiKey.startsWith('sk_test_XXXX')) {
      return { skipped: 'stripe no configurado' };
    }

    const { data: studios } = await fetchAllRows<{ id: string; stripe_account_id: string }>(
      '(global)', 'studios',
      (from, to) => admin
        .from('studios')
        .select('id, stripe_account_id')
        .not('stripe_account_id', 'is', null)
        .is('suspendido_en', null)
        .order('id').range(from, to),
    );
    if (!studios.length) return { estudios: 0, reembolsos: 0, disputas: 0 };

    const stripe = new Stripe(apiKey, { apiVersion: '2026-06-24.dahlia' });
    let reembolsos = 0;
    let disputas = 0;
    for (const s of studios) {
      const studio = s as { id: string; stripe_account_id: string };
      try {
        reembolsos += await conciliarRefundsEstudio(admin, stripe, studio);
      } catch (e) {
        Sentry.captureException(e instanceof Error ? e : new Error('conciliar-reembolsos'), {
          level: 'error', tags: { area: 'cobros', tipo: 'conciliar-reembolsos' }, extra: { studioId: studio.id },
        });
      }
      try {
        // F-12/F-13: mismo barrido de refunds, rama POS — ventas de datáfono/
        // Bizum presencial no tienen `reciboId`, así que necesitan su propio
        // filtro y llamador (procesarReembolsoVentaPos), pero comparten la
        // misma lista de refunds de Stripe.
        reembolsos += await conciliarRefundsPosEstudio(admin, stripe, studio);
      } catch (e) {
        Sentry.captureException(e instanceof Error ? e : new Error('conciliar-reembolsos-pos'), {
          level: 'error', tags: { area: 'cobros', tipo: 'conciliar-reembolsos-pos' }, extra: { studioId: studio.id },
        });
      }
      try {
        disputas += await conciliarDisputesEstudio(admin, stripe, studio);
      } catch (e) {
        Sentry.captureException(e instanceof Error ? e : new Error('conciliar-disputas'), {
          level: 'error', tags: { area: 'cobros', tipo: 'conciliar-disputas' }, extra: { studioId: studio.id },
        });
      }
      try {
        // P-1: backstop del CIERRE de una disputa ya conocida — ver el
        // comentario largo junto a `conciliarDisputasAbiertasEstudio`.
        disputas += await conciliarDisputasAbiertasEstudio(admin, stripe, studio);
      } catch (e) {
        Sentry.captureException(e instanceof Error ? e : new Error('conciliar-disputas-abiertas'), {
          level: 'error', tags: { area: 'cobros', tipo: 'conciliar-disputas-abiertas' }, extra: { studioId: studio.id },
        });
      }
    }
    return { estudios: studios.length, reembolsos, disputas };
  }
);

async function conciliarRefundsEstudio(
  admin: SupabaseClient,
  stripe: Stripe,
  studio: { id: string; stripe_account_id: string },
): Promise<number> {
  const desde = Math.floor(Date.now() / 1000) - VENTANA_HORAS * 3600;
  let aplicados = 0;
  let vistos = 0;

  // Se lista por la fecha de CREACIÓN DEL REEMBOLSO, no la del charge: un
  // charge antiguo reembolsado hoy tiene que entrar en la ventana de hoy. El
  // `charge` se expande para leer `amount`/`amount_refunded`/`refunded` sin
  // una llamada aparte por reembolso.
  for await (const refund of stripe.refunds.list(
    { created: { gte: desde }, limit: 100, expand: ['data.charge'] },
    { stripeAccount: studio.stripe_account_id },
  )) {
    vistos++;
    if (vistos > TECHO) {
      Sentry.captureMessage('[conciliar-reembolsos] techo de paginado de refunds alcanzado', {
        level: 'error', tags: { area: 'cobros', tipo: 'techo-paginado' },
        extra: { studioId: studio.id, techo: TECHO },
      });
      break;
    }
    // `pending`/`canceled` todavía no movió dinero de verdad; `failed` es
    // justo el caso D-8 que este cron deja fuera de alcance (ver cabecera).
    if (refund.status !== 'succeeded') continue;

    const charge = typeof refund.charge === 'string' ? null : refund.charge;
    if (!charge) continue; // el expand debería traerlo siempre; defensivo.
    const piId = typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id;
    if (!piId) continue;

    let pi: Stripe.PaymentIntent;
    try {
      pi = await stripe.paymentIntents.retrieve(piId, {}, { stripeAccount: studio.stripe_account_id });
    } catch (e) {
      Sentry.captureException(e instanceof Error ? e : new Error('conciliar-reembolsos retrieve PI'), {
        level: 'error', tags: { area: 'cobros', tipo: 'conciliar-reembolsos' },
        extra: { studioId: studio.id, paymentIntentId: piId },
      });
      continue;
    }

    const reciboId = pi.metadata?.reciboId;
    const esRecibo = ORIGENES_CON_RECIBO.has(pi.metadata?.origen ?? '');
    if (!reciboId || !esRecibo) continue;

    const cargo = {
      id: charge.id, refunded: charge.refunded === true,
      amount: charge.amount ?? null, amountRefunded: charge.amount_refunded ?? null,
    };
    // PR-14: igual que el webhook, una clase COMPENSADA solo se revierte con TODOS los
    // reembolsos del cargo ya salidos (este puede estar `succeeded` y otro `pending`).
    const reembolsosConfirmados = reembolsoTotalDelCargo(cargo) && esReciboDePagoOnline(reciboId)
      ? await reembolsosDelCargoConfirmados(stripe, charge.id, studio.stripe_account_id)
      : undefined;
    const resultado = await procesarChargeRefunded(admin, {
      studioId: studio.id, reciboId,
      // 32ª pasada de auditoría: mismo motivo que el webhook — reparte el
      // reembolso entre plan y matrícula cuando el cargo los combinó.
      reciboMatriculaId: pi.metadata?.reciboMatriculaId ?? null,
      origenPi: pi.metadata?.origen,
      charge: cargo,
      fuente: 'conciliador',
      paymentIntentId: piId, reembolsosConfirmados,
    });

    // Registro de AUDITORÍA de lo recuperado — no es la fuente de
    // idempotencia (esa la da `procesarChargeRefunded` por sí mismo), así
    // que un fallo aquí no debe tumbar el barrido.
    const esTotal = origenDeReembolso({
      refunded: charge.refunded === true, acumulado: charge.amount_refunded ?? 0, total: charge.amount ?? 0,
    }) === 'REEMBOLSO_TOTAL';
    const { error: errAuditoria } = await admin.from('webhook_reembolsos').upsert({
      pi_stripe_id: piId,
      charge_stripe_id: charge.id,
      recibo_id: reciboId,
      amount_refunded_cents: charge.amount_refunded ?? 0,
      total_charge_cents: charge.amount ?? 0,
      es_reembolso_total: esTotal,
    }, { onConflict: 'pi_stripe_id,charge_stripe_id' });
    if (errAuditoria) {
      console.error('[conciliar-reembolsos] no se pudo dejar el registro de auditoría', piId, errAuditoria.message);
    }

    if (!resultado.ok) {
      Sentry.captureMessage('[conciliar-reembolsos] refund recuperado pero no se pudo aplicar', {
        level: 'error', tags: { area: 'cobros', tipo: 'conciliar-reembolsos-fallo' },
        extra: { studioId: studio.id, reciboId, paymentIntentId: piId, error: resultado.error },
      });
      continue;
    }
    if (resultado.huboEfecto) {
      aplicados++;
      // El webhook NO hizo su trabajo: se avisa siempre que este barrido
      // aplica algo de verdad, mismo criterio que `conciliar-cobros.ts`.
      Sentry.captureMessage('[conciliar-reembolsos] refund recuperado (el webhook no lo entregó)', {
        level: 'warning', tags: { area: 'cobros', tipo: 'conciliado' },
        extra: { studioId: studio.id, reciboId, paymentIntentId: piId, chargeId: charge.id },
      });
    }
  }
  return aplicados;
}

/**
 * F-12/F-13: red de seguridad de reembolsos POS, mismo patrón que
 * `conciliarRefundsEstudio` pero para `pos_terminal`/`pos_bizum` — esas
 * ventas no tienen `reciboId` (`ventas_pos` no lleva la máquina de
 * entrega/bono que sí necesita `registrarDevolucion` con un recibo), así que
 * la venta se localiza por PaymentIntent dentro de `procesarReembolsoVentaPos`
 * en vez de leerse aquí.
 */
async function conciliarRefundsPosEstudio(
  admin: SupabaseClient,
  stripe: Stripe,
  studio: { id: string; stripe_account_id: string },
): Promise<number> {
  const desde = Math.floor(Date.now() / 1000) - VENTANA_HORAS * 3600;
  let aplicados = 0;
  let vistos = 0;

  for await (const refund of stripe.refunds.list(
    { created: { gte: desde }, limit: 100, expand: ['data.charge'] },
    { stripeAccount: studio.stripe_account_id },
  )) {
    vistos++;
    if (vistos > TECHO) {
      Sentry.captureMessage('[conciliar-reembolsos] techo de paginado de refunds POS alcanzado', {
        level: 'error', tags: { area: 'cobros', tipo: 'techo-paginado' },
        extra: { studioId: studio.id, techo: TECHO },
      });
      break;
    }
    if (refund.status !== 'succeeded') continue;

    const charge = typeof refund.charge === 'string' ? null : refund.charge;
    if (!charge) continue;
    const piId = typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id;
    if (!piId) continue;

    let pi: Stripe.PaymentIntent;
    try {
      pi = await stripe.paymentIntents.retrieve(piId, {}, { stripeAccount: studio.stripe_account_id });
    } catch (e) {
      Sentry.captureException(e instanceof Error ? e : new Error('conciliar-reembolsos-pos retrieve PI'), {
        level: 'error', tags: { area: 'cobros', tipo: 'conciliar-reembolsos-pos' },
        extra: { studioId: studio.id, paymentIntentId: piId },
      });
      continue;
    }

    if (!ORIGENES_POS.has(pi.metadata?.origen ?? '')) continue;

    // `amount_refunded` cuenta también los pendientes: con alguno sin confirmar, se deja para la siguiente pasada.
    if (await reembolsosDelCargoConfirmados(stripe, charge.id, studio.stripe_account_id) !== true) continue;

    const resultado = await procesarReembolsoVentaPos(admin, {
      studioId: studio.id, paymentIntentId: piId,
      charge: {
        id: charge.id, refunded: charge.refunded === true,
        amount: charge.amount ?? null, amountRefunded: charge.amount_refunded ?? null,
      },
      fuente: 'conciliador',
    });

    if (!resultado.ok) {
      Sentry.captureMessage('[conciliar-reembolsos] refund POS recuperado pero no se pudo aplicar', {
        level: 'error', tags: { area: 'cobros', tipo: 'conciliar-reembolsos-pos-fallo' },
        extra: { studioId: studio.id, paymentIntentId: piId, error: resultado.error },
      });
      continue;
    }
    if (resultado.huboEfecto) {
      aplicados++;
      Sentry.captureMessage('[conciliar-reembolsos] refund POS recuperado (el webhook no lo entregó)', {
        level: 'warning', tags: { area: 'cobros', tipo: 'conciliado' },
        extra: { studioId: studio.id, paymentIntentId: piId, chargeId: charge.id },
      });
    }
  }
  return aplicados;
}

async function conciliarDisputesEstudio(
  admin: SupabaseClient,
  stripe: Stripe,
  studio: { id: string; stripe_account_id: string },
): Promise<number> {
  const desde = Math.floor(Date.now() / 1000) - VENTANA_HORAS * 3600;
  let aplicadas = 0;
  let vistas = 0;

  for await (const dispute of stripe.disputes.list(
    { created: { gte: desde }, limit: 100 },
    { stripeAccount: studio.stripe_account_id },
  )) {
    vistas++;
    if (vistas > TECHO) {
      Sentry.captureMessage('[conciliar-reembolsos] techo de paginado de disputes alcanzado', {
        level: 'error', tags: { area: 'cobros', tipo: 'techo-paginado' },
        extra: { studioId: studio.id, techo: TECHO },
      });
      break;
    }

    const piId = typeof dispute.payment_intent === 'string' ? dispute.payment_intent : dispute.payment_intent?.id;
    if (!piId) continue;

    let pi: Stripe.PaymentIntent;
    try {
      pi = await stripe.paymentIntents.retrieve(piId, {}, { stripeAccount: studio.stripe_account_id });
    } catch (e) {
      Sentry.captureException(e instanceof Error ? e : new Error('conciliar-disputas retrieve PI'), {
        level: 'error', tags: { area: 'cobros', tipo: 'conciliar-disputas' },
        extra: { studioId: studio.id, paymentIntentId: piId },
      });
      continue;
    }

    const reciboId = pi.metadata?.reciboId;
    const esRecibo = ORIGENES_CON_RECIBO.has(pi.metadata?.origen ?? '');
    if (!reciboId || !esRecibo) continue;

    // `open`/`under_review`/etc → todavía no está cerrada: aplica el efecto
    // de "creada" (marca disputa_estado + avisa), idempotente porque el
    // UPDATE de `disputa_estado` no discrimina por valor previo. Un estado
    // cerrado (`lost`/`won`/`warning_closed`/…) aplica el cierre, que sí
    // mueve dinero si es `lost`.
    const cerrada = ESTADOS_DISPUTA_CERRADA.includes(dispute.status);
    const resultado = cerrada
      ? await procesarDisputeClosed(admin, {
          studioId: studio.id, reciboId, disputeStatus: dispute.status, disputeId: dispute.id,
          chargeId: typeof dispute.charge === 'string' ? dispute.charge : dispute.charge?.id ?? null,
          amount: dispute.amount ?? null, fuente: 'conciliador', paymentIntentId: piId,
        })
      : await procesarDisputeCreated(admin, {
          studioId: studio.id, reciboId, disputeStatus: dispute.status, disputeId: dispute.id,
          dueByUnix: dispute.evidence_details?.due_by ?? null, fuente: 'conciliador',
        });

    const { error: errAuditoria } = await admin.from('webhook_disputas').upsert({
      pi_stripe_id: piId,
      dispute_stripe_id: dispute.id,
      recibo_id: reciboId,
      dispute_status: dispute.status,
    }, { onConflict: 'pi_stripe_id,dispute_stripe_id' });
    if (errAuditoria) {
      console.error('[conciliar-reembolsos] no se pudo dejar el registro de auditoría de disputa', piId, errAuditoria.message);
    }

    if (!resultado.ok) {
      Sentry.captureMessage('[conciliar-reembolsos] disputa recuperada pero no se pudo aplicar', {
        level: 'error', tags: { area: 'cobros', tipo: 'conciliar-disputas-fallo' },
        extra: { studioId: studio.id, reciboId, paymentIntentId: piId, error: resultado.error },
      });
      continue;
    }
    if (resultado.huboEfecto) {
      aplicadas++;
      Sentry.captureMessage('[conciliar-reembolsos] disputa recuperada (el webhook no la entregó)', {
        level: 'warning', tags: { area: 'cobros', tipo: 'conciliado' },
        extra: { studioId: studio.id, reciboId, paymentIntentId: piId, disputeId: dispute.id, disputeStatus: dispute.status },
      });
    }
  }
  return aplicadas;
}

// Auditoría 23ª pasada (4-sep-2026), P-1. `conciliarDisputesEstudio` (arriba)
// lista por `dispute.created` en una ventana de 24h — pero una disputa se
// RESUELVE 30-75 días después de crearse, así que un `charge.dispute.closed`
// tardío nunca cae dentro de esa ventana. El webhook responde 200 ANTES de
// procesar (ver cabecera del fichero), así que si esa entrega concreta falla,
// este cron era el único rescate — y no llegaba: recibo COBRADO para siempre
// sobre un chargeback perdido de verdad.
//
// Consulta INVERTIDA a propósito: en vez de listar disputas recientes de
// Stripe (que no sabe cuáles nos interesan), se listan LOS RECIBOS que
// nuestra propia BD ya sabe que tienen una disputa sin cerrar y se pregunta a
// Stripe, uno a uno, si ha cambiado. Sin ventana de tiempo — una disputa
// abierta hace 75 días sigue siendo candidata mientras no se resuelva.
//
// Sin riesgo de doble procesamiento con `conciliarDisputesEstudio` ni con el
// webhook: en `procesarDisputeClosed` el sellado de `disputa_estado` es un
// valor absoluto, el paso a DEVUELTO lleva `.neq('estado','DEVUELTO')` y
// `registrarDevolucion` tiene UNIQUE por `referencia`. Que las dos funciones
// se solapen alguna vez sobre la misma disputa no duplica ningún efecto.
//
// También rescata la disputa PERDIDA a medio aplicar (el proceso murió entre
// sellar `lost` y terminar el cierre). Qué recibo cuenta como tal, y por qué
// `lost` + estado ≠ DEVUELTO no basta, está en lib/billing/disputas-por-conciliar.ts.
// Coste acotado: las perdidas ya aplicadas se descartan con la anotación en
// `devoluciones` ANTES de llamar a Stripe, y esa consulta solo se hace si hay
// alguna perdida pendiente de decidir.
async function conciliarDisputasAbiertasEstudio(
  admin: SupabaseClient,
  stripe: Stripe,
  studio: { id: string; stripe_account_id: string },
): Promise<number> {
  let cerradas = 0;
  const ahora = new Date();

  const { data: conDisputa } = await fetchAllRows<ReciboConDisputa>(
    studio.id, 'recibos',
    (from, to) => admin
      .from('recibos')
      .select('id, disputa_stripe_id, disputa_estado, estado, fecha_devolucion')
      .eq('studio_id', studio.id)
      .not('disputa_stripe_id', 'is', null)
      .not('disputa_estado', 'in', `(${ESTADOS_DISPUTA_SIN_RESCATE.join(',')})`)
      .order('id').range(from, to),
  );

  // `null` = no se sabe qué chargebacks están ya anotados → ninguna perdida se
  // rescata en esta pasada (fail-closed: sin saberlo, no se mueve el estado de
  // un recibo que alguien pudo haber cobrado a mano).
  let anotadas: Set<string> | null = new Set();
  const referencias = referenciasChargebackPorComprobar(conDisputa, ahora);
  if (referencias.length) {
    const { data: devs, error: errDevs } = await admin.from('devoluciones')
      .select('referencia')
      .eq('studio_id', studio.id)
      .in('referencia', referencias);
    if (errDevs) {
      anotadas = null;
      Sentry.captureMessage('[conciliar-reembolsos] no se pudo comprobar qué disputas perdidas ya están anotadas', {
        level: 'error', tags: { area: 'cobros', tipo: 'conciliar-disputas-perdidas' },
        extra: { studioId: studio.id, detalle: errDevs.message },
      });
    } else {
      anotadas = new Set((devs ?? []).map(d => d.referencia as string));
    }
  }

  for (const rec of conDisputa) {
    const accion = clasificarReciboConDisputa(rec, anotadas, ahora);
    if (accion === 'ignorar') continue;
    if (accion === 'dudosa') {
      Sentry.captureMessage('[conciliar-reembolsos] disputa perdida sin anotar sobre un recibo tocado a mano: no se toca', {
        level: 'warning', tags: { area: 'cobros', tipo: 'conciliar-disputas-perdidas' },
        extra: { studioId: studio.id, reciboId: rec.id, disputeId: rec.disputa_stripe_id, estado: rec.estado },
      });
      continue;
    }
    const rescate = accion === 'rescatar';

    let dispute: Stripe.Dispute;
    try {
      dispute = await stripe.disputes.retrieve(rec.disputa_stripe_id, {}, { stripeAccount: studio.stripe_account_id });
    } catch (e) {
      Sentry.captureException(e instanceof Error ? e : new Error('conciliar-disputas-abiertas retrieve dispute'), {
        level: 'error', tags: { area: 'cobros', tipo: 'conciliar-disputas-abiertas' },
        extra: { studioId: studio.id, reciboId: rec.id, disputeId: rec.disputa_stripe_id },
      });
      continue;
    }

    if (rescate) {
      // `lost` es terminal en Stripe: si ahora dice otra cosa, lo que no cuadra
      // es nuestro recibo, y eso no se arregla moviendo su estado a ciegas.
      if (dispute.status !== 'lost') {
        Sentry.captureMessage('[conciliar-reembolsos] recibo con disputa perdida que Stripe no da por perdida: no se toca', {
          level: 'error', tags: { area: 'cobros', tipo: 'conciliar-disputas-perdidas' },
          extra: { studioId: studio.id, reciboId: rec.id, disputeId: dispute.id, disputeStatus: dispute.status },
        });
        continue;
      }
    } else if (!ESTADOS_DISPUTA_CERRADA.includes(dispute.status)) {
      continue; // sigue abierta, nada que hacer todavía.
    }

    const resultado = await procesarDisputeClosed(admin, {
      studioId: studio.id, reciboId: rec.id, disputeStatus: dispute.status, disputeId: dispute.id,
      chargeId: typeof dispute.charge === 'string' ? dispute.charge : dispute.charge?.id ?? null,
      amount: dispute.amount ?? null, fuente: 'conciliador',
      paymentIntentId: typeof dispute.payment_intent === 'string' ? dispute.payment_intent : dispute.payment_intent?.id ?? null,
    });

    const { error: errAuditoria } = await admin.from('webhook_disputas').upsert({
      pi_stripe_id: typeof dispute.payment_intent === 'string' ? dispute.payment_intent : dispute.payment_intent?.id ?? null,
      dispute_stripe_id: dispute.id,
      recibo_id: rec.id,
      dispute_status: dispute.status,
    }, { onConflict: 'pi_stripe_id,dispute_stripe_id' });
    if (errAuditoria) {
      console.error('[conciliar-reembolsos] no se pudo dejar el registro de auditoría de disputa (cierre tardío)', dispute.id, errAuditoria.message);
    }

    if (!resultado.ok) {
      Sentry.captureMessage('[conciliar-reembolsos] cierre tardío de disputa recuperado pero no se pudo aplicar', {
        level: 'error', tags: { area: 'cobros', tipo: 'conciliar-disputas-abiertas-fallo' },
        extra: { studioId: studio.id, reciboId: rec.id, disputeId: dispute.id, error: resultado.error },
      });
      continue;
    }
    if (resultado.huboEfecto) {
      cerradas++;
      Sentry.captureMessage(rescate
        ? '[conciliar-reembolsos] disputa perdida a medio aplicar recuperada'
        : '[conciliar-reembolsos] cierre tardío de disputa recuperado (fuera de la ventana de 24h del otro barrido)', {
        level: 'warning', tags: { area: 'cobros', tipo: 'conciliado' },
        extra: { studioId: studio.id, reciboId: rec.id, disputeId: dispute.id, disputeStatus: dispute.status },
      });
    }
  }
  return cerradas;
}
