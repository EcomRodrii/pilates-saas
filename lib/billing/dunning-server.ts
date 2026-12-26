import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
import { planificarTrasFallo, debeAutoCancelarSuscripcion, type PlanReintento } from './dunning.ts';
import { esReciboDeDiferencia, aplicarVueltaDePlan } from './volver-plan-anterior.ts';
import { enviarEmailImpago } from '../emails/impago-server.ts';
import { penalizacionDelRecibo } from './penalizacion-aprobar-reglas.ts';
import { seguirCreditosAlRecibo } from './creditos-recibo-server.ts';
import { plazoConfirmacionAgotado, ultimoDiaParaConfirmar } from './confirmacion-plazo.ts';
import { appUrl } from '../app-url.ts';

// Registra un intento de cobro FALLIDO de un recibo y avanza su ciclo de dunning:
// cuenta el intento, reprograma el siguiente reintento (día +3 / +7 del
// vencimiento, ver `planificarTrasFallo`) o marca el recibo FALLIDO tras el
// tercero, y notifica — a la socia solo en el 1.er fallo y
// en el fallo definitivo, al estudio (in-app) solo en el fallo definitivo.
//
// Lo usan el webhook de Stripe (devolución de un adeudo SEPA) y el barrido diario
// de dunning (rechazo síncrono de tarjeta), para que ambos métodos sigan el mismo
// flujo. La actualización del recibo es la parte crítica (lanza si falla); los
// avisos son best-effort (no rompen el flujo de cobro).
// `studioId` es obligatorio a propósito: `admin` es service-role y bypassa RLS,
// así que sin acotar por tenant un reciboId de otro estudio avanzaría su ciclo de
// dunning (y le mandaría avisos a sus socias). Debe venir de una fuente fiable —
// en el webhook, de la cuenta Connect que firma el evento, no de la metadata.
export async function registrarFalloCobro(params: {
  admin: SupabaseClient;
  reciboId: string;
  studioId: string;
  esSepa: boolean;
  ahoraISO: string;
  /** El banco pide que confirme la clienta: cambia lo que se le dice, no el ciclo de reintentos. */
  requiereAutenticacion?: boolean;
  /** Venció la gracia para confirmarlo: impago definitivo ya, sin sumar un intento que no hubo. */
  agotado?: boolean;
  /** Con `agotado`: la sesión y el pago leídos. Si desde entonces hay otro cobro en marcha, no se escribe. */
  siSigue?: { checkoutSessionId: string | null; paymentIntentId: string | null };
}): Promise<{ estado: 'PENDIENTE' | 'FALLIDO'; intentos: number } | null> {
  const { admin, reciboId, studioId, esSepa, ahoraISO } = params;

  const { data: rec } = await admin
    .from('recibos')
    .select('id, studio_id, socio_id, suscripcion_id, concepto, importe, fecha_vencimiento, intentos_reintento')
    .eq('id', reciboId)
    .eq('studio_id', studioId)
    .maybeSingle();
  if (!rec) return null;

  const plan: PlanReintento = params.agotado
    ? { estado: 'FALLIDO', intentos: rec.intentos_reintento ?? 0, proximoReintento: null, esPrimerFallo: false, esDefinitivo: true }
    : planificarTrasFallo(rec.intentos_reintento ?? 0, rec.fecha_vencimiento, ahoraISO);

  const escritura = admin
    .from('recibos')
    .update({
      estado: plan.estado,
      intentos_reintento: plan.intentos,
      proximo_reintento: plan.proximoReintento,
      ...(esSepa ? { sepa_estado: 'failed' } : {}),
      // Desde aquí manda el impago de siempre, no la espera de una confirmación.
      confirmacion_pendiente_desde: null,
    })
    .eq('id', reciboId)
    .eq('studio_id', studioId)
    // Mismo guardia de estados que sus dos hermanas (`confirmarCobroExitoso`
    // más abajo y `procesarChargeRefunded` en procesar-reembolso.ts): solo se
    // avanza el ciclo de dunning sobre un recibo REINTENTABLE. Sin esto, un
    // `charge.failed`/`payment_intent.payment_failed` tardío —o el reenvío de
    // un evento viejo— RESUCITABA a PENDIENTE un recibo ya COBRADO o ya
    // DEVUELTO, y encima le mandaba a la socia el email de impago de un cobro
    // que sí se hizo. Un adeudo SEPA puede fallar semanas después del
    // succeeded original, así que la secuencia es real, no teórica.
    // COBRADO solo se admite en SEPA: un adeudo se marca COBRADO al liquidar y
    // el banco puede devolverlo SEMANAS despues (R-transaction), asi que ahi el
    // fallo tardio es REAL y hay que procesarlo — excluirlo dejaba el recibo
    // COBRADO con dinero que nunca entro. Con tarjeta no existe ese caso: tras
    // un succeeded no llega un failed del mismo PaymentIntent, asi que solo
    // puede ser el reenvio de un evento viejo. DEVUELTO nunca se resucita.
    .in('estado', esSepa
      ? ['PENDIENTE', 'FALLIDO', 'EN_CURSO', 'COBRADO']
      : ['PENDIENTE', 'FALLIDO', 'EN_CURSO']);
  const sigue = params.siSigue;
  if (sigue) {
    escritura.is('cobro_mostrador_pi', null).is('cobro_off_session_clave', null);
    if (sigue.checkoutSessionId) escritura.eq('checkout_session_id', sigue.checkoutSessionId);
    else escritura.is('checkout_session_id', null);
    if (sigue.paymentIntentId) escritura.eq('stripe_payment_intent_id', sigue.paymentIntentId);
    else escritura.is('stripe_payment_intent_id', null);
  }
  const { data: actualizado, error } = await escritura.select('id');
  if (error) throw new Error(error.message);
  // 0 filas = el recibo existe (se leyó arriba) pero su estado ya no admite
  // reintento. No es un error, pero tampoco es normal: se reporta para poder
  // distinguir el reenvío inocente de un evento de un fallo de cobro real que
  // se está perdiendo.
  if (!actualizado || actualizado.length === 0) {
    Sentry.captureMessage('[dunning] fallo de cobro ignorado: el recibo ya no es reintentable', {
      level: 'warning', tags: { area: 'cobros', tipo: 'dunning' },
      extra: {
        reciboId, studioId, esSepa,
        queHacer: 'El recibo está COBRADO o DEVUELTO: no se avanza su ciclo de dunning ni se avisa al cliente. Revisar si el fallo era real y llegó tarde.',
      },
    });
    return null;
  }

  // Si el recibo es el de una penalización, la penalización refleja el fallo ya
  // (`escrituraPorEstadoDelRecibo`): un adeudo SEPA dado por cobrado en
  // `processing` que ahora falla deja de contar como COBRADA —la liquidación de
  // la instructora la imputaba sin el dinero— y pasa a RECIBO_CREADO si vuelve al
  // dunning, o a FALLIDA si se agotó. Cubre las tres llamadas (webhook, dunning y
  // su red SEPA). Nunca lanza; lo que no escriba lo recoge el barrido horario del
  // cron de penalizaciones. Import dinámico y solo para estos recibos: ese módulo
  // usa alias `@/`, que `node --test` no resuelve.
  if (penalizacionDelRecibo(reciboId)) {
    try {
      const { seguirPenalizacionAlRecibo } = await import('./penalizacion-recibo-server.ts');
      await seguirPenalizacionAlRecibo(admin, { studioId, reciboId });
    } catch (e) {
      Sentry.captureException(e instanceof Error ? e : new Error('No se pudo reflejar el fallo de cobro en la penalización'), {
        level: 'error', tags: { area: 'cobros', tipo: 'penalizacion-recibo' }, extra: { reciboId, studioId },
      });
    }
  }

  // Un adeudo SEPA dado por COBRADO que el banco devuelve después: el dinero no
  // está, así que los créditos de «Renovar plan» que dio se revierten (lo
  // gastado queda por compensar). Solo SEPA puede venir de COBRADO; con tarjeta
  // el recibo nunca estuvo cobrado y no hay nada que revertir. Nunca lanza.
  if (esSepa) {
    await seguirCreditosAlRecibo(admin, { studioId, reciboId });
  }

  // Hallazgo A (auditoría dunning 2026-08-10): al agotar los 3 reintentos la
  // suscripción se quedaba ACTIVA para siempre con `fecha_fin` ya vencida —
  // la reserva de plaza está a salvo (tieneEntitlementActivo/calcularEstadoSuscripcion
  // sí miran fecha_fin), pero los contadores que solo filtran por
  // `estado === 'ACTIVA'` (MRR, "bonos activos"...) se inflaban con el tiempo.
  // Mismo valor de enum que ya usa el resto del repo para "esta suscripción ya
  // no está vigente y no se debe reintentar/renovar" — el botón "Cancelar
  // suscripción" de la ficha de clienta (studio-context.tsx) escribe el mismo
  // 'CANCELADA', así que este camino automático queda con el mismo estado (y
  // habilita el mismo botón "Reactivar" que el manual).
  //
  // Best-effort (no tira el registro del fallo, ya guardado arriba) pero
  // idempotente de verdad: el UPDATE va condicionado a `estado = 'ACTIVA'`,
  // así que un reintento del webhook/cron sobre un recibo ya FALLIDO es un
  // no-op silencioso, nunca un segundo efecto ni un error.
  // La diferencia de un cambio de plan no es la cuota: el periodo ya está pagado. Vuelve a su plan anterior.
  let cancelarPorImpago = debeAutoCancelarSuscripcion(plan, rec.suscripcion_id);
  // Con la vuelta hecha no queda nada que pagar: no se manda «no hemos podido cobrar» ni «revisa tu método de pago».
  let volvioAlPlanAnterior = false;
  if (cancelarPorImpago && esReciboDeDiferencia(rec.id)) {
    const vuelta = await aplicarVueltaDePlan(admin, { studioId, reciboId });
    if (vuelta.que !== 'impago_normal') cancelarPorImpago = false;
    if (vuelta.que === 'revisar') {
      Sentry.captureException(new Error(`No se ha podido volver al plan anterior: ${vuelta.motivo}`), {
        level: 'error', tags: { area: 'cobros', tipo: 'dunning' }, extra: { reciboId, suscripcionId: rec.suscripcion_id },
      });
    }
    volvioAlPlanAnterior = vuelta.que === 'vuelto';
  }
  if (cancelarPorImpago) {
    // supabase-js NO lanza ante un 5xx de PostgREST: devuelve `{ error }`. Con solo
    // el try/catch, un fallo aquí dejaba la suscripción ACTIVA con el recibo ya
    // FALLIDO y no avisaba a nadie.
    const avisarFalloAutoCancelar = (e: unknown) => {
      Sentry.captureException(e instanceof Error ? e : new Error('Fallo al auto-cancelar suscripción tras impago definitivo'), {
        level: 'error', tags: { area: 'cobros', tipo: 'dunning' }, extra: { reciboId, suscripcionId: rec.suscripcion_id },
      });
    };
    try {
      const { error: errCancelar } = await admin
        .from('suscripciones')
        .update({ estado: 'CANCELADA' })
        .eq('id', rec.suscripcion_id)
        .eq('studio_id', studioId)
        .eq('estado', 'ACTIVA');
      if (errCancelar) avisarFalloAutoCancelar(new Error(errCancelar.message));
    } catch (e) {
      avisarFalloAutoCancelar(e);
    }
    // Sin cuota: si el estudio eligió «Liberar sus clases», fuera las de su plaza
    // fija ya (con las otras políticas la BD no lista ninguna). El cron nocturno
    // también lo haría, pero puede haber una clase mañana. Best-effort.
    try {
      if (rec.socio_id) {
        const { soltarReservasPlazaFijaSinCuota } = await import('@/lib/db/supabase-data-admin');
        await soltarReservasPlazaFijaSinCuota(admin, { studioId, socioId: rec.socio_id });
      }
    } catch (e) {
      Sentry.captureException(e instanceof Error ? e : new Error('Fallo al soltar plazas fijas tras impago definitivo'), {
        level: 'warning', tags: { area: 'plazas-fijas', tipo: 'dunning' }, extra: { reciboId, suscripcionId: rec.suscripcion_id },
      });
    }
  }

  if (!volvioAlPlanAnterior && (plan.esPrimerFallo || plan.esDefinitivo)) {
    // Best-effort: un fallo notificando no debe tirar el registro del fallo de cobro.
    try {
      await notificarFalloCobro({ admin, rec, plan, requiereAutenticacion: params.requiereAutenticacion });
      // Notification Engine: solo al quedar FALLIDO (requiere acción manual) se
      // avisa a la propietaria + socia in-app/push. El email a la socia (1.er
      // fallo informativo o definitivo) lo sigue enviando notificarFalloCobro.
      // Mismo evento sirve para avisar de la cancelación por impago: el texto
      // ("revisa tu método de pago") ya es genérico, no hace falta uno nuevo.
      if (plan.esDefinitivo) {
        const { emitirPagoFallido } = await import('../notifications/emit.ts');
        await emitirPagoFallido(admin, { studioId, reciboId });
      }
    } catch (e) {
      Sentry.captureException(e instanceof Error ? e : new Error('Fallo al notificar impago'), {
        level: 'warning', tags: { area: 'cobros', tipo: 'dunning' }, extra: { reciboId },
      });
    }
  }

  return { estado: plan.estado, intentos: plan.intentos };
}

// Confirma un cobro que Stripe ya liquidó (`payment_intent.succeeded`): marca
// el recibo COBRADO, renueva la suscripción y sella la factura del ciclo.
//
// Nació para SEPA (adeudo asíncrono: el webhook ES el camino normal) y la usan
// el webhook y el reconciliador de `lib/inngest/dunning.ts` (backstop cuando
// el webhook nunca llegó) — misma función, para que las vías no diverjan.
//
// D-6 (auditoría 20-ago): también TARJETA. El cobro con tarjeta guardada es
// síncrono (`cobrarReciboOffSession` persiste al confirmar), así que aquí el
// webhook no es el camino normal sino la RED: recoge el COBRADO_SIN_PERSISTIR
// (cargo OK en Stripe, UPDATE del recibo fallido) y el caso D-5 de respuesta
// perdida cuando la clave de idempotencia ya expiró (>24 h). Es la pieza que
// cierra de verdad la ventana que documenta lib/billing/clasificar-error-cobro.ts.
//
// `studioId` viene siempre de una fuente fiable del llamante (la cuenta
// Connect del evento, o el propio recibo ya scopeado por estudio), nunca de la
// metadata del PaymentIntent.
//
// La implementación vive junto al dueño único (lib/billing/confirmar-cobro.ts),
// que sí se puede probar con `node --test`; este módulo no, por la cascada de
// imports de los avisos de impago. Se reexporta con el mismo nombre para no
// tocar a sus llamadores (webhook y `lib/inngest/dunning.ts`).
export { confirmarCobroExitoso } from './confirmar-cobro.ts';

async function notificarFalloCobro(params: {
  admin: SupabaseClient;
  rec: { id: string; studio_id: string; socio_id: string | null; concepto: string; importe: number };
  plan: PlanReintento;
  requiereAutenticacion?: boolean;
}) {
  const { admin, rec, plan } = params;

  const socio = rec.socio_id
    ? (await admin.from('socios').select('nombre, email').eq('id', rec.socio_id).maybeSingle()).data as { nombre: string | null; email: string | null } | null
    : null;
  const estudio = (await admin.from('studios').select('nombre').eq('id', rec.studio_id).maybeSingle()).data as { nombre: string | null } | null;
  const estudioNombre = estudio?.nombre ?? undefined;

  // Email a la socia (1.er fallo informativo o fallo definitivo).
  if (socio?.email) {
    await enviarEmailImpago({
      to: socio.email,
      toName: socio.nombre ?? 'cliente',
      estudioNombre,
      studioId: rec.studio_id,
      concepto: rec.concepto,
      importe: rec.importe,
      definitivo: plan.esDefinitivo,
      requiereAutenticacion: params.requiereAutenticacion,
    });
  }

  // El aviso in-app a la dueña al quedar FALLIDO lo emite ahora el Notification
  // Engine (evento pago.fallido, ver registrarFalloCobro) — ya no se escribe a la
  // tabla legacy `notificaciones`.
}

/** El aviso de «confírmalo desde la app», una vez. Best-effort. */
export async function avisarPagoPorConfirmar(admin: SupabaseClient, p: { studioId: string; reciboId: string }): Promise<void> {
  const { data: rec } = await admin.from('recibos')
    .select('studio_id, socio_id, concepto, importe, fecha_vencimiento')
    .eq('id', p.reciboId).eq('studio_id', p.studioId).maybeSingle();
  if (!rec?.socio_id) return;
  const socio = (await admin.from('socios').select('nombre, email').eq('id', rec.socio_id).maybeSingle()).data;
  const estudio = (await admin.from('studios').select('nombre, slug').eq('id', p.studioId).maybeSingle()).data;
  if (!socio?.email) return;
  await enviarEmailImpago({
    to: socio.email, toName: socio.nombre ?? 'cliente', estudioNombre: estudio?.nombre ?? undefined, studioId: p.studioId,
    concepto: rec.concepto, importe: rec.importe, definitivo: false,
    // Con la gracia ya pasada no se promete una fecha: que hable con el estudio.
    confirmar: estudio?.slug && !plazoConfirmacionAgotado(rec.fecha_vencimiento, new Date().toISOString())
      ? { url: `${appUrl()}/portal/${estudio.slug}/pagos`, hasta: ultimoDiaParaConfirmar(rec.fecha_vencimiento) } : undefined,
    requiereAutenticacion: true,
  });
}
