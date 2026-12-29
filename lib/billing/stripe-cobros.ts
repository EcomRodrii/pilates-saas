import { renovacionDePagoUnico } from '@/lib/billing/recibo-pago-unico';
import Stripe from 'stripe';
import * as Sentry from '@sentry/nextjs';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { applicationFeeAmount } from '@/lib/billing/stripe-fees';
import { comprobarModoStripe } from '@/lib/billing/modo-stripe';
import { elegirMetodoCobro } from '@/lib/billing/metodo-cobro';
import { estadoCobroCuenta } from '@/lib/billing/cuenta-puede-cobrar';
import { marcarPendienteConfirmar } from '@/lib/billing/confirmacion-pago';
import { avisarPagoPorConfirmar } from '@/lib/billing/dunning-server';
import { penalizacionDelRecibo } from '@/lib/billing/penalizacion-aprobar-reglas';
import { clasificarErrorCobro, pideAutenticacion } from '@/lib/billing/clasificar-error-cobro';
import { puedeIntentarCobro, type CuotaParaCobrar, type MotivoSinCobro, type ReciboParaCobrar, type ViaCobro } from '@/lib/billing/cobro-permitido';
import { PREFIJO_RECIBO_PENALIZACION } from '@/lib/billing/penalizacion-aprobar-reglas';
import { tipoPlanEmbebido } from '@/lib/billing/renovacion-adoptable';
import { MINUTOS_COBRO_MOSTRADOR_ABANDONADO } from '@/lib/billing/pago-online-al-cobrar-a-mano';
import { cerrarCobroOffSession, registrarIntentoCobro } from '@/lib/billing/confirmar-cobro';
import {
  claveCobroOffSession, clasificarReservaPerdida, COLUMNAS_RELECTURA_RESERVA, desenlaceDeEstadoPi, marcarAdeudoEnCurso, MENSAJE_COBRO_EN_MARCHA,
  MENSAJE_CLAVE_CON_OTROS_DATOS, MENSAJE_RESERVA_SIN_CONFIRMAR, reservarCobroOffSession, soltarMarcaCobroOffSession,
  type FilaReciboReserva, type MarcaCobroOffSession,
} from '@/lib/billing/cobro-off-session-marca';
import { soltarCobroDeMostradorDelRecibo, soltarPagosEnMarchaAntesDeCobrar } from '@/lib/cobros/antes-de-cobrar-a-mano-servidor';
import { bloqueoPorModoPrueba } from '../payments/modo-prueba.ts';

// A-1: esta función corre SIEMPRE en servidor (ruta charge-off-session y
// ejecutor de Inngest) sin sesión de usuario. Con el cliente anónimo, RLS
// denegaba las lecturas de recibos/socios y la escritura del recibo (no hay
// política anon en esas tablas) → el cobro "no encontraba" el recibo y fallaba
// en silencio. Se usa el cliente service-role, que es lo correcto aquí.

// Lógica de cobro off-session extraída de app/api/stripe/charge-off-session
// (DECISION-OS-ARQUITECTURA.md §12, punto 7 — el único refactor del proyecto).
// La reutiliza esa ruta (aprobación desde Automatizaciones) y el ejecutor F3
// del Decision OS (aprobación de una Recomendacion tipo RECUPERAR_PAGOS), con
// idempotencyKey de Stripe: un reintento del step de Inngest tras un fallo de
// red nunca duplica el cargo.

export type CobroErrorCode = 'PENDIENTE_CONFIRMAR' | 'NO_CONFIGURADO' | 'NO_ENCONTRADO' | 'NO_PENDIENTE' | 'SIN_TARJETA' | 'SIN_STRIPE_CONECTADO' | 'CUENTA_NO_LISTA' | 'FALLO_COBRO' | 'ERROR_TRANSITORIO' | 'SUSCRIPCION_PAUSADA' | 'MODO_STRIPE_CRUZADO'
  // Política de recibos al cancelar una cuota (migr 20260915215311, `cobro-permitido.ts`).
  | 'CUOTA_CANCELADA' | 'RECIBO_ANULADO' | 'SIN_REINTENTOS'
  // Otro cobro de este recibo está en vuelo (tarjeta guardada, datáfono o, en el
  // cobro diario, un pago online): no se ha cobrado. Ver cobro-off-session-marca.ts.
  | 'COBRO_EN_MARCHA'
  // La renovación de una cuota que aún no ha vencido: el cobro automático espera.
  | 'CUOTA_SIN_VENCER'
  // La renovación de un bono de pago único: la base no lo recarga, así que no se cobra por ninguna vía.
  | 'PAGO_UNICO';

export interface ResultadoCobro {
  ok: boolean;
  status?: string;
  error?: string;
  errorCode?: CobroErrorCode;
  importe?: number;
  // Cobro correcto en Stripe cuya persistencia falló: ok=true, pero el llamante
  // NO debe darlo por cerrado — el recibo requiere reconciliación manual.
  aviso?: 'COBRADO_SIN_PERSISTIR';
  /** El banco exige que confirme el pago la clienta (3DS): se le dice, porque reintentar no lo arregla. */
  requiereAutenticacion?: boolean;
  /**
   * Con `CUENTA_NO_LISTA`, cuál de las tres: Stripe dice que la cuenta del estudio no puede cobrar (lo arregla el
   * estudio), no nos da acceso a ella (403: el estudio lo retiró y no nos enteramos, o nuestra clave no es la buena) o
   * no ha contestado (pasajero). El código es el mismo a propósito: ninguna cuenta como intento.
   */
  cuentaStripe?: 'NO_PUEDE' | 'SIN_ACCESO' | 'SIN_RESPUESTA';
}

const MENSAJE_PIDE_CONFIRMAR_EN_LA_APP =
  'El banco pide que confirme el pago. Se le ha pedido que lo haga desde la app; no se reintenta solo.';

const MENSAJE_PIDE_AUTENTICACION =
  'El banco pidió autenticación adicional (3DS) que no se puede completar sin el cliente presente. Cóbraselo de otra forma (en el estudio o por transferencia).';

export async function cobrarReciboOffSession(params: {
  reciboId: string;
  socioId: string;
  studioId: string;
  /** AUTOMATICO = el cobro diario (dunning). Por defecto STAFF: alguien lo pide, o lo aprobó. */
  via?: ViaCobro;
  /** Aprobar a mano una penalización: un recibo marcado «sin reintentos» (clase cancelada) no se cobra, ni a mano. */
  rechazarSinReintentos?: boolean;
}): Promise<ResultadoCobro> {
  // A-10 + Dunning (0041): la Idempotency-Key de Stripe se ancla al recibo Y al
  // número de intento (intentos_reintento). Anclarla SOLO al recibo evitaba el
  // doble cargo de dos aprobaciones simultáneas del MISMO cobro, pero rompía el
  // dunning: un reintento devolvía el MISMO PaymentIntent ya fallido en lugar de
  // intentar de nuevo. Con `-i${intento}` cada reintento es un cargo nuevo, y dos
  // disparadores del mismo intento siguen deduplicados. Se calcula más abajo, tras
  // cargar el recibo (necesita su intentos_reintento).
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || key.startsWith('sk_test_XXXX')) {
    return { ok: false, error: 'Stripe no configurado', errorCode: 'NO_CONFIGURADO' };
  }
  // El modo de la clave tiene que pegar con dónde corre esto. Va AQUÍ, en el
  // único sitio por el que pasa todo cobro automático (dunning, penalizaciones,
  // charge-off-session): un `npm run dev` con el `.env.local` de producción
  // copiado cobraría de verdad a socias reales, y una clave de test en
  // producción marcaría recibos COBRADO sin que entrara un euro.
  // Ver lib/billing/modo-stripe.ts.
  const modo = comprobarModoStripe();
  if (!modo.puedeCobrar) {
    return { ok: false, error: modo.motivo ?? 'Modo de Stripe incompatible con el entorno', errorCode: 'MODO_STRIPE_CRUZADO' };
  }
  const stripe = new Stripe(key, { apiVersion: '2026-06-24.dahlia' });

  const admin = getSupabaseAdmin();
  if (!admin) {
    return { ok: false, error: 'Servicio no configurado (service role)', errorCode: 'NO_CONFIGURADO' };
  }

  const [{ data: recibo, error: reciboError }, { data: socio, error: socioError }, { data: studio, error: studioError }] = await Promise.all([
    // Multi-tenancy: recibo y socia se filtran TAMBIÉN por studio_id. Con
    // service-role no hay RLS que lo haga, así que sin este filtro un reciboId de
    // otro estudio se cobraba contra la cuenta de Stripe del estudio llamante.
    admin.from('recibos').select('*').eq('id', params.reciboId).eq('studio_id', params.studioId).single(),
    admin.from('socios').select('*').eq('id', params.socioId).eq('studio_id', params.studioId).single(),
    admin.from('studios').select('stripe_account_id').eq('id', params.studioId).single(),
  ]);

  if (reciboError || !recibo) {
    return { ok: false, error: 'Recibo no encontrado', errorCode: 'NO_ENCONTRADO' };
  }
  // Modo de prueba: no se cobra ninguna tarjeta real. Este código no cuenta como intento fallido en el dunning.
  const enPrueba = await bloqueoPorModoPrueba(admin, params.studioId);
  if (enPrueba) {
    return { ok: false, error: enPrueba, errorCode: 'MODO_STRIPE_CRUZADO' };
  }
  // El filtro de arriba comprueba que el recibo es del estudio y que la socia es
  // del estudio — pero NO que el recibo sea DE ESA SOCIA. Dos de los tres
  // llamantes (`/api/stripe/charge-off-session` y `/api/cobros/cobrar-online`)
  // toman `socioId` del body sin cruzarlo con nada, así que el recibo de A se
  // cobraba a la tarjeta guardada de B: un cargo real a una tarjeta ajena, y el
  // `metadata.socioId` del PaymentIntent apuntando a quien no lo debía. No cruza
  // estudios, pero un typo en la UI basta para provocarlo.
  if (recibo.socio_id !== params.socioId) {
    return { ok: false, error: 'Recibo no encontrado', errorCode: 'NO_ENCONTRADO' };
  }
  // ¿Se puede intentar cobrar ahora? LA regla (`cobro-permitido.ts`), con el
  // estado ACTUAL de la cuota, leído aquí mismo y no en el barrido: un recibo
  // desprogramado o una cuota cancelada entre la lectura del dunning y este
  // momento ya no se cobra.
  //   · STAFF (por defecto): PENDIENTE o FALLIDO (recuperación manual tras
  //     agotar el dunning); una cuota PAUSADA no se cobra (sin esto, un recibo
  //     generado ANTES de congelar se cobraba durante la pausa y la renovación
  //     reactivaba la suscripción sin que nadie lo pidiera).
  //   · AUTOMATICO: además, reintento programado, sin la marca «sin reintentos»,
  //     y una cuota CANCELADA solo si al cancelar se eligió seguir reintentando.
  //   · ANULADO: nunca.
  let cuota: CuotaParaCobrar | null = null;
  if (recibo.suscripcion_id) {
    const { data: sus, error: susError } = await admin
      .from('suscripciones').select('estado, fecha_fin, plan_id, bolsas, planes_tarifa(tipo)').eq('id', recibo.suscripcion_id).eq('studio_id', params.studioId).maybeSingle();
    // Sin poder leer la cuota no se cobra: el siguiente intento lo repite.
    if (susError) return { ok: false, error: 'No se ha podido comprobar la cuota de este recibo', errorCode: 'ERROR_TRANSITORIO' };
    cuota = sus
      ? { estado: sus.estado as string, tipoPlan: tipoPlanEmbebido(sus.planes_tarifa), fechaFin: (sus.fecha_fin as string | null) ?? null }
      : null;
    // Un bono de pago único no lo recarga la base: cobrar su renovación sería cobrar sin dar nada. Aquí pasan el cobro
    // diario, los reintentos y todo cobro a mano con el método guardado.
    if (recibo.es_renovacion === true) {
      const pagoUnico = await renovacionDePagoUnico(admin, params.studioId, sus);
      if (pagoUnico === null) return { ok: false, error: 'No se ha podido comprobar la cuota de este recibo', errorCode: 'ERROR_TRANSITORIO' };
      if (pagoUnico) return { ok: false, error: 'Es un bono de pago único: no se cobra su renovación', errorCode: 'PAGO_UNICO' };
    }
  }
  // Un recibo de PENALIZACIÓN marcado «sin reintentos» (su clase se canceló) no se cobra por NINGUNA vía de cobro: ni el cobro online
  // de Cobros, ni el cargo manual, ni la aprobación. Lo revisa una persona autorizada. La marca de una cuota cancelada (recibos que no son
  // de penalización) sigue permitiendo el cobro a mano, como siempre.
  const rechazarSinReintentos = params.rechazarSinReintentos === true || params.reciboId.startsWith(PREFIJO_RECIBO_PENALIZACION);
  const permiso = puedeIntentarCobro(
    {
      estado: recibo.estado as string,
      proximoReintento: (recibo.proximo_reintento as string | null) ?? null,
      trasCancelarCuota: (recibo.tras_cancelar_cuota as ReciboParaCobrar['trasCancelarCuota']) ?? null,
      esRenovacion: (recibo.es_renovacion as boolean | null) ?? null,
    },
    cuota,
    params.via ?? 'STAFF',
    undefined,
    { rechazarSinReintentos: rechazarSinReintentos },
  );
  if (!permiso.ok) return resultadoSinPermiso(permiso.motivo);
  const intentosLeidos = (recibo.intentos_reintento as number | null) ?? null;
  // Se distingue "no existe / no es de este estudio" de "existe pero sin método":
  // con el filtro por studio_id, una socia de otro tenant llega aquí como null y
  // decir "no tiene método de pago" sería engañoso.
  if (socioError || !socio) {
    return { ok: false, error: 'Cliente no encontrado', errorCode: 'NO_ENCONTRADO' };
  }
  if (!socio.stripe_customer_id) {
    return { ok: false, error: 'El cliente no tiene método de pago guardado', errorCode: 'SIN_TARJETA' };
  }
  // Elige método: SEPA domiciliado (si la socia lo tiene listo y preferido) o
  // tarjeta guardada. Si no hay ninguno, no se puede cobrar sola.
  const metodo = elegirMetodoCobro(socio);
  if (!metodo.ok) {
    return { ok: false, error: 'El cliente no tiene tarjeta ni mandato SEPA guardado', errorCode: 'SIN_TARJETA' };
  }
  if (studioError || !studio?.stripe_account_id) {
    return { ok: false, error: 'El estudio no tiene Stripe conectado', errorCode: 'SIN_STRIPE_CONECTADO' };
  }

  // Verifica que la cuenta conectada del estudio PUEDE cobrar antes de intentarlo.
  // Si el onboarding de Stripe está a medias (charges_enabled=false) o la cuenta
  // se desconectó, el cargo fallaría con un error críptico; mejor avisar claro.
  let sinAcceso = false;
  const cobro = await estadoCobroCuenta(stripe, studio.stripe_account_id, {
    siFalla: e => { sinAcceso = (e as { statusCode?: number } | null)?.statusCode === 403; },
  });
  if (cobro === 'NO_PUEDE') {
    return {
      ok: false, errorCode: 'CUENTA_NO_LISTA', cuentaStripe: cobro,
      error: 'La cuenta de Stripe del estudio aún no puede cobrar. Completa el onboarding en Stripe (verificación de identidad y cuenta bancaria).',
    };
  }
  if (cobro === 'SIN_RESPUESTA') {
    return { ok: false, error: 'No se pudo verificar la cuenta de Stripe del estudio (¿desconectada?).', errorCode: 'CUENTA_NO_LISTA', cuentaStripe: sinAcceso ? 'SIN_ACCESO' : cobro };
  }

  const amountCents = Math.round(recibo.importe * 100);
  // Idempotency-Key: recibo + nº de intento + método + importe (ver nota al inicio y
  // `claveCobroOffSession`). Es también el valor de la marca de «cobro en marcha».
  // Con el método dentro, cobrar con la tarjeta que la alumna acaba de cambiar es
  // otro intento (otra clave) y no un `idempotency_error`; lo que impide cobrar dos
  // veces mientras el de antes siga sin saberse es la marca (`reservarCobroOffSession`).
  const idempotencyKey = claveCobroOffSession(params.reciboId, intentosLeidos, {
    paymentMethodId: metodo.paymentMethodId, importeCentimos: amountCents,
  }) + (recibo.confirmacion_pendiente_desde
    // Tras un 3DS descartado no se sumó intento: sin esto, Stripe devolvería la respuesta del viejo.
    ? `-3ds-${recibo.stripe_payment_intent_id ?? recibo.confirmacion_pendiente_desde}` : '');
  // R2: take-rate de plataforma (apagado por defecto; ver lib/billing/stripe-fees.ts).
  const fee = applicationFeeAmount(amountCents);
  const esSepa = metodo.metodo === 'SEPA';
  const via = params.via ?? 'STAFF';

  // Reserva del recibo para ESTE intento, justo antes de llamar a Stripe y después
  // de todo lo que puede decir «no» sin cobrar. El cargo se crea y se confirma en
  // la misma llamada, así que no hay un «después» donde avisar a tiempo: sin la
  // marca, un «Marcar cobrado» (o el banco, o la remesa) entre la lectura de
  // arriba y el cargo cobraba el recibo dos veces. Mientras esté puesta, ninguna
  // de esas puertas lo cobra. Ver lib/billing/cobro-off-session-marca.ts.
  //
  // A mano (STAFF), antes de reservar: un pago online que la clienta tenga ABIERTO
  // se cierra en Stripe, y un cobro del datáfono abandonado se cancela — el mismo
  // dueño que «marcar cobrado» (`soltarPagosEnMarchaAntesDeCobrar`). Sin esto,
  // «Cobrar online» cargaba la tarjeta guardada con el enlace de pago de la clienta
  // todavía pagable, y si lo terminaba entraban DOS cobros reales. Si ya lo pagó,
  // o no se puede saber, no se cobra. El cobro diario no lo necesita: ya no cobra
  // con un pago online abierto (`.is('checkout_session_id', null)`).
  // Con la marca de este intento ya puesta (un reintento del mismo intento) no se
  // mira: lo decide la reserva (`REENTRANTE`), y el primer intento ya lo cerró.
  let checkoutLeido: string | null | undefined;
  if (via === 'STAFF' && !recibo.cobro_off_session_clave) {
    const pagos = await soltarPagosEnMarchaAntesDeCobrar(
      admin, { studioId: params.studioId, reciboId: params.reciboId },
      async () => ({ tipo: 'listo' as const, stripe, cuenta: studio.stripe_account_id as string }),
    );
    if (!pagos.ok) return { ok: false, error: pagos.mensaje, errorCode: 'COBRO_EN_MARCHA' };
    checkoutLeido = pagos.checkoutLeido;
  } else if (via === 'AUTOMATICO' && recibo.cobro_mostrador_pi && !recibo.cobro_off_session_clave) {
    // Un datáfono o Bizum del mostrador que nadie canceló (la ficha se cerró, el
    // sondeo perdió la red) dejaba el recibo fuera del cobro diario y de la remesa
    // para siempre, sin aviso (revisión del 5-oct, #5). Se le pregunta a quien lo
    // empezó, con el MISMO dueño y el mismo margen que cuando la alumna paga online:
    // terminado sin cobrar, se suelta; esperando más de 30 min, se cancela ESE cobro
    // (nunca la acción del lector) y se suelta; en curso, cobrado o sin saberlo, hoy no.
    const mostrador = await soltarCobroDeMostradorDelRecibo(
      admin,
      {
        studioId: params.studioId, reciboId: params.reciboId, referencia: recibo.cobro_mostrador_pi as string,
        checkoutSessionId: (recibo.cobro_mostrador_checkout_session_id as string | null) ?? null,
      },
      async () => ({ tipo: 'listo' as const, stripe, cuenta: studio.stripe_account_id as string }),
      { cancelarPendienteTrasMs: MINUTOS_COBRO_MOSTRADOR_ABANDONADO * 60_000 },
    );
    if (mostrador.tipo !== 'SEGUIR') return { ok: false, error: MENSAJE_COBRO_EN_MARCHA.MOSTRADOR, errorCode: 'COBRO_EN_MARCHA' };
  }

  let marca: MarcaCobroOffSession;
  // La marca la ha puesto ESTA llamada (no es la de un intento anterior que vuelve a entrar).
  let reservadaAhora = false;
  const reserva = await reservarCobroOffSession(admin, {
    studioId: params.studioId, reciboId: params.reciboId, clave: idempotencyKey, via,
    intentos: intentosLeidos, ahoraISO: new Date().toISOString(), checkoutLeido,
    rechazarSinReintentos: rechazarSinReintentos,
  });
  if (reserva.tipo === 'ERROR') {
    // No se llegó a Stripe: no se ha cobrado nada y el siguiente intento lo repite.
    console.error('[cobrarReciboOffSession] no se pudo reservar el recibo', params.reciboId, reserva.error);
    return { ok: false, error: MENSAJE_RESERVA_SIN_CONFIRMAR, errorCode: 'ERROR_TRANSITORIO' };
  }
  if (reserva.tipo === 'RESERVADA') {
    marca = reserva.marca;
    reservadaAhora = true;
  } else {
    const { data: fila, error: errFila } = await admin.from('recibos').select(COLUMNAS_RELECTURA_RESERVA)
      .eq('id', params.reciboId).eq('studio_id', params.studioId).maybeSingle();
    if (errFila) return { ok: false, error: MENSAJE_RESERVA_SIN_CONFIRMAR, errorCode: 'ERROR_TRANSITORIO' };
    const perdida = clasificarReservaPerdida((fila as FilaReciboReserva | null) ?? null, {
      clave: idempotencyKey, via, cuota, ahora: new Date(), checkoutLeido,
      rechazarSinReintentos: rechazarSinReintentos,
    });
    switch (perdida.tipo) {
      case 'NO_ENCONTRADO':
        return { ok: false, error: 'Recibo no encontrado', errorCode: 'NO_ENCONTRADO' };
      case 'SIN_PERMISO':
        return resultadoSinPermiso(perdida.motivo);
      case 'EN_MARCHA':
        return { ok: false, error: MENSAJE_COBRO_EN_MARCHA[perdida.por], errorCode: 'COBRO_EN_MARCHA' };
      case 'CAMBIO':
        return { ok: false, error: MENSAJE_RESERVA_SIN_CONFIRMAR, errorCode: 'ERROR_TRANSITORIO' };
      case 'REENTRANTE':
        // El mismo intento, todavía joven (reintento del step, «Reintentar» tras un
        // 503): se sigue con la MISMA clave y Stripe devuelve lo que ya hizo.
        marca = perdida.marca;
        break;
    }
  }
  // El banco exige confirmarlo (3DS): el recibo espera a que lo haga ella, sin contar intento.
  // Solo tarjeta y cuotas o compras, no penalizaciones. `null` = no se pudo dejar así.
  const dejarPorConfirmar = async (paymentIntentId: string | undefined): Promise<ResultadoCobro | null> => {
    if (esSepa || !paymentIntentId || penalizacionDelRecibo(params.reciboId)) return null;
    const r = await marcarPendienteConfirmar(admin, {
      studioId: params.studioId, reciboId: params.reciboId, clave: marca.clave, paymentIntentId, ahoraISO: new Date().toISOString(),
    });
    if (!r.ok) return null;
    if (r.nuevo) {
      try {
        await avisarPagoPorConfirmar(admin, { studioId: params.studioId, reciboId: params.reciboId });
      } catch (e) {
        Sentry.captureException(e, { level: 'warning', tags: { area: 'cobros', tipo: 'pendiente-confirmar' } });
      }
    }
    return { ok: false, errorCode: 'PENDIENTE_CONFIRMAR', error: MENSAJE_PIDE_CONFIRMAR_EN_LA_APP, requiereAutenticacion: true };
  };
  // Rechazo o 3DS: no entró dinero, el recibo vuelve a poder cobrarse. Si no se
  // puede soltar, la suelta el conciliador después de preguntar a Stripe.
  const soltarMarca = async () => {
    try {
      await soltarMarcaCobroOffSession(admin, { studioId: params.studioId, reciboId: params.reciboId, marca });
    } catch (e) {
      console.error('[cobrarReciboOffSession] no se pudo soltar la marca del cobro', params.reciboId, e);
    }
  };

  try {
    const paymentIntent = await stripe.paymentIntents.create({
      amount: amountCents,
      currency: 'eur',
      customer: socio.stripe_customer_id,
      payment_method: metodo.paymentMethodId,
      // SEPA se cobra por adeudo domiciliado; la tarjeta usa el flujo por defecto.
      ...(esSepa ? { payment_method_types: ['sepa_debit'] } : {}),
      ...(esSepa && metodo.mandateId ? { mandate: metodo.mandateId } : {}),
      off_session: true,
      confirm: true,
      metadata: { reciboId: params.reciboId, socioId: params.socioId, origen: esSepa ? 'sepa_recibo' : 'tarjeta_recibo' },
      ...(fee !== undefined ? { application_fee_amount: fee } : {}),
    }, { stripeAccount: studio.stripe_account_id, idempotencyKey });

    // SEPA es ASÍNCRONO: tras confirmar off-session el estado normal es
    // 'processing' (el adeudo tarda días y puede devolverse hasta 8 semanas).
    // NO es un fallo: el recibo pasa a EN_CURSO y el webhook
    // (payment_intent.succeeded / .payment_failed) lo resolverá — PR-4. Solo se
    // marca COBRADO cuando Stripe confirma 'succeeded'.
    if (esSepa && paymentIntent.status === 'processing') {
      // F-31 (auditoría 20ª pasada): regla de la casa incumplida — su gemelo
      // de abajo (rama 'succeeded') ya acota por studio_id, este no. No
      // explotable hoy (`params.reciboId` ya viene validado contra
      // `studio_id` por el SELECT del arranque de la función), pero un
      // UPDATE de dinero nunca debe depender de que esa validación previa
      // se mantenga si el código de alrededor cambia.
      // Compare-and-set: si el recibo se anuló o se cobró por otro lado entre la
      // comprobación y el adeudo, no se pisa (y se avisa: hay un adeudo en marcha).
      // La marca se quita en el mismo UPDATE; si falla, se queda (hay un adeudo en
      // vuelo) y la resuelve el conciliador con el PaymentIntent en `processing`.
      const { error: updErr, tocadas } = await marcarAdeudoEnCurso(admin, {
        studioId: params.studioId, reciboId: params.reciboId, paymentIntentId: paymentIntent.id,
      });
      if (!updErr && tocadas === 0) {
        Sentry.captureMessage('Adeudo SEPA enviado sobre un recibo que ya no estaba pendiente (¿anulado o cobrado?): revisar y devolver si toca', {
          level: 'error', tags: { area: 'cobros', tipo: 'reconciliacion' },
          extra: { reciboId: params.reciboId, socioId: params.socioId, paymentIntentId: paymentIntent.id },
        });
      }
      if (updErr) {
        Sentry.captureException(new Error(`Adeudo SEPA enviado pero no se pudo marcar el recibo EN_CURSO: ${updErr}`), {
          level: 'error', tags: { area: 'cobros', tipo: 'reconciliacion' },
          extra: { reciboId: params.reciboId, socioId: params.socioId, paymentIntentId: paymentIntent.id },
        });
      }
      return { ok: true, status: paymentIntent.status, importe: recibo.importe };
    }

    if (paymentIntent.status === 'succeeded') {
      // I6: Stripe YA cobró. La transición a COBRADO la hace el dueño único
      // (lib/billing/confirmar-cobro.ts) con compare-and-set: antes esto era un
      // UPDATE sin filtro de estado sobre la lectura de arriba, y si el recibo
      // cambiaba entre medias (lo cobraba el mostrador, lo cerraba el webhook)
      // se pisaba sin enterarse nadie. Si gana, aplica renovación y factura (y
      // marca `factura_pendiente_sellar` si el sellado falla); guarda además el
      // cargo, sin el cual no se puede devolver desde el panel.
      //
      // `avisarSocia: false`: este camino síncrono nunca ha mandado email de
      // justificante, y empezar a hacerlo en cada cobro automático sería un
      // cambio de producto, no un arreglo.
      // El cierre (y su aviso a Sentry si no se puede) vive junto al dueño
      // único, donde tiene tests: `cerrarCobroOffSession`. Si devuelve
      // `COBRADO_SIN_PERSISTIR` el llamante NO debe darlo por cerrado: antes
      // marcaba el cobro como EJECUTADO y el fallo quedaba invisible.
      const cierre = await cerrarCobroOffSession(admin, {
        studioId: params.studioId, reciboId: params.reciboId, socioId: params.socioId,
        metodo: metodo.metodo, paymentIntentId: paymentIntent.id,
      });
      // ⚠️ Auditoría 2026-09-23 (PAY-2): este es EL camino duplicable y no
      // dejaba ni una línea en `cobros_intentos`. La Idempotency-Key lleva el
      // nº de intento (`-i${intentos_reintento}`), así que el reintento del día
      // siguiente es una clave NUEVA: un cargo real distinto. El detector
      // `detectar_dobles_cobros` cuenta PaymentIntents distintos por recibo y
      // aquí no se escribía ninguno: era ciego justo donde hay dinero que
      // devolver. Se anota SIEMPRE que Stripe haya cobrado; 'pendiente' cuando
      // el cargo entró pero el recibo no quedó cerrado.
      await registrarIntentoCobro(admin, {
        paymentIntentId: paymentIntent.id,
        studioId: params.studioId,
        reciboId: params.reciboId,
        origen: 'off_session',
        desenlace: cierre.aviso ? 'pendiente' : 'cobrado',
      });
      return { ok: true, status: paymentIntent.status, importe: recibo.importe, ...cierre };
    }

    // Una tarjeta en `processing`: dinero en vuelo, no un rechazo. La marca se
    // queda (ninguna puerta a mano lo cobra) y lo cierra su webhook, o el
    // conciliador. No cuenta como intento fallido.
    if (desenlaceDeEstadoPi(paymentIntent.status, esSepa) === 'DESCONOCIDO') {
      Sentry.captureMessage('[cobrarReciboOffSession] cargo con tarjeta guardada sin terminar: lo cerrará su webhook', {
        level: 'warning', tags: { area: 'cobros', tipo: 'cobro-transitorio' },
        extra: { reciboId: params.reciboId, studioId: params.studioId, paymentIntentId: paymentIntent.id, status: paymentIntent.status },
      });
      return {
        ok: false, status: paymentIntent.status, errorCode: 'ERROR_TRANSITORIO',
        error: 'El banco aún está procesando el cargo. No lo cobres de otra forma: se confirmará solo.',
      };
    }

    // requires_action u otro estado no terminal: la tarjeta necesita
    // autenticación (3DS) que no se puede completar sin la socia presente. No ha
    // entrado dinero: el recibo se suelta para poder cobrarlo de otra forma.
    if (!esSepa && paymentIntent.status === 'requires_action') {
      const espera = await dejarPorConfirmar(paymentIntent.id);
      if (espera) return espera;
    }
    await soltarMarca();
    return {
      ok: false, status: paymentIntent.status, errorCode: 'FALLO_COBRO',
      error: esSepa
        ? `El adeudo SEPA no se pudo iniciar (estado: ${paymentIntent.status}). Revisa el mandato del cliente.`
        : MENSAJE_PIDE_AUTENTICACION,
    };
  } catch (err) {
    // El mensaje de Stripe/JS es para el log, nunca para la socia ni para quien
    // aprueba el cobro desde Automatizaciones (mismo criterio que setup-sepa).
    const detalle = err instanceof Stripe.errors.StripeError
      ? err.message
      : (err instanceof Error ? err.message : 'Error desconocido al cobrar');
    console.error('[cobrarReciboOffSession]', detalle);

    // D-5 (auditoría 20-ago): un fallo de infraestructura NO es un rechazo del
    // cobro. El porqué completo (y la trampa del doble cargo real que había
    // aquí: contador arriba → clave de idempotencia nueva → si el cargo
    // original entró y se perdió la respuesta, segundo cargo) está en
    // lib/billing/clasificar-error-cobro.ts, que es donde la regla se fija con
    // tests. El dunning ya trata cualquier código distinto de FALLO_COBRO como
    // "omitido, se reintenta el siguiente barrido sin contar intento" — que
    // con la MISMA clave de idempotencia es exactamente el reintento seguro.
    const clase = clasificarErrorCobro(err);
    // `idempotency_error`: Stripe NO ha hecho nada con ESTA petición; la clave ya se
    // usó con otros datos. La clave lleva método e importe, así que esto es un fallo
    // nuestro y no puede quedar en silencio (antes se leía como transitorio y el
    // recibo se quedaba ~24 h sin poder cobrarse). El contador no sube (no es un
    // rechazo). La marca:
    //   · si ESTA llamada la puso (RESERVADA), se suelta: cuando estaba libre, el uso
    //     anterior de la clave ya estaba resuelto sin dinero (rechazo, 3DS o el
    //     conciliador tras preguntar a Stripe), y esta petición no hizo nada;
    //   · si venía de antes (REENTRANTE: el mismo intento, todavía joven), SE QUEDA:
    //     ese primer uso pudo cobrar, y lo resuelve el conciliador preguntando a Stripe.
    if (clase === 'CLAVE_CON_OTROS_DATOS') {
      Sentry.captureMessage('[cobrarReciboOffSession] idempotency_error: la clave de este intento ya se usó con otros datos', {
        level: 'error',
        tags: { area: 'cobros', tipo: 'idempotencia' },
        extra: { reciboId: params.reciboId, socioId: params.socioId, studioId: params.studioId, idempotencyKey, detalle, reservadaAhora },
      });
      if (reservadaAhora) await soltarMarca();
      return { ok: false, errorCode: 'COBRO_EN_MARCHA', error: MENSAJE_CLAVE_CON_OTROS_DATOS };
    }
    if (clase === 'ERROR_TRANSITORIO') {
      Sentry.captureMessage('[cobrarReciboOffSession] fallo transitorio: el desenlace del cargo es DESCONOCIDO', {
        level: 'warning',
        tags: { area: 'cobros', tipo: 'cobro-transitorio' },
        extra: { reciboId: params.reciboId, socioId: params.socioId, studioId: params.studioId, idempotencyKey, detalle },
      });
      return {
        ok: false, errorCode: 'ERROR_TRANSITORIO',
        error: 'Stripe no respondió y el cobro quedó sin confirmar. Se reintentará solo con la misma clave, sin riesgo de doble cargo.',
      };
    }
    // Rechazo de la tarjeta o petición inválida: el cargo no se hizo.
    if (pideAutenticacion(err)) {
      const espera = await dejarPorConfirmar((err as { payment_intent?: { id?: string } }).payment_intent?.id);
      if (espera) return espera;
    }
    await soltarMarca();
    if (pideAutenticacion(err)) {
      return { ok: false, error: MENSAJE_PIDE_AUTENTICACION, errorCode: 'FALLO_COBRO', requiereAutenticacion: true };
    }
    return { ok: false, error: 'No se pudo completar el cobro. Inténtalo de nuevo más tarde.', errorCode: 'FALLO_COBRO' };
  }
}

/** Lo que dice `puedeIntentarCobro`, en el idioma de este módulo. */
function resultadoSinPermiso(motivo: MotivoSinCobro): ResultadoCobro {
  switch (motivo) {
    case 'ANULADO':
      return { ok: false, error: 'Este recibo está anulado: no se cobra', errorCode: 'RECIBO_ANULADO' };
    case 'CUOTA_PAUSADA':
      return { ok: false, error: 'La suscripción está congelada: descongélala antes de cobrar este recibo', errorCode: 'SUSCRIPCION_PAUSADA' };
    case 'CUOTA_CANCELADA':
      return { ok: false, error: 'La cuota de este recibo está cancelada: no se cobra sola', errorCode: 'CUOTA_CANCELADA' };
    case 'SIN_REINTENTOS':
      return { ok: false, error: 'Este recibo quedó sin cobros automáticos al cancelar la cuota', errorCode: 'SIN_REINTENTOS' };
    case 'NO_PENDIENTE':
    case 'SIN_REINTENTO_PROGRAMADO':
      return { ok: false, error: 'Este recibo ya no está pendiente', errorCode: 'NO_PENDIENTE' };
    case 'CUOTA_SIN_VENCER':
      return { ok: false, error: 'Es la renovación de una cuota que aún no ha vencido: se cobrará cuando venza', errorCode: 'CUOTA_SIN_VENCER' };
  }
}
