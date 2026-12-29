import 'server-only';
import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
import {
  claveDePagoDeClase, comoQuedoSinCancelar, decidirPagoDeClase, SEGUNDOS_PREPARANDOSE, MENSAJE_PAGO_DE_CLASE_EN_CURSO, MENSAJE_PAGO_PREPARANDOSE, CODIGO_PAGO_A_MEDIAS, MENSAJE_PAGO_DE_CLASE_A_MEDIAS,
  MENSAJE_PAGO_ANTERIOR_SIN_CERRAR, MENSAJE_PAGO_ANTERIOR_SIN_COMPROBAR, MENSAJE_PAGO_DE_PANTALLA_SIN_CERRAR, MENSAJE_PAGO_SIN_PREPARAR,
  type ContenidoPagoClase, type FilaPagoClase,
} from '@/lib/billing/pago-de-clase';
import { CODIGO_PAGO_SIN_DEMOSTRAR, esSuCobro, loEmpezo, MENSAJE_PAGO_SIN_DEMOSTRAR, type Titularidad } from '@/lib/billing/intencion-pago-clase';
import { quienPaga } from '@/lib/billing/clave-checkout-embebido';
import { claveMatriculaDePagoClase, plazaDePICancelado, plazaDeSesionCaducada } from '@/lib/billing/cupo-matricula-abandonado';
import { liberarCupoMatriculaUnaVez } from '@/lib/billing/matricula-online';
import { liberarPlazaPorRef, liberarPlazasSinCobroDe } from '@/lib/opening/cupo';
import { CODIGO_PAGO_EN_CURSO } from '@/lib/billing/pago-en-curso';
import { esTablaQueFalta } from '@/lib/db/tabla-que-falta';

// ─────────────────────────────────────────────────────────────────────────────
// El dueño de «el pago abierto de una clase» (P06 · Fase A). La regla está en
// `pago-de-clase.ts`; aquí la base de datos y Stripe.
//
// ⚠️ Si la tabla todavía no existe (código desplegado antes que la migración
// 20261006052737), devuelve `sin-tabla` y la ruta cobra como antes: nunca se
// queda nadie sin poder pagar por el orden de despliegue.
// ─────────────────────────────────────────────────────────────────────────────

const COLUMNAS = 'id, estado, plan_id, codigo_descuento_id, spot_id, importe_centimos, matricula_centimos, cupo_matricula, referencia_stripe, payment_intent_id, creado_en, actualizado_en';

export type PreparacionPagoClase =
  | { tipo: 'crear'; fila: FilaPagoClase }
  | { tipo: 'recrear'; fila: FilaPagoClase }
  | { tipo: 'reutilizar'; fila: FilaPagoClase; pi: Stripe.PaymentIntent }
  | RechazoPagoClase
  | { tipo: 'sin-tabla' };
type RechazoPagoClase = { tipo: 'rechazo'; status: 409 | 503; codigo: string; error: string; pi?: string };

function sinTabla(e: { code?: string } | null | undefined): boolean {
  return esTablaQueFalta(e);
}

/**
 * Busca el pago vivo de esta persona en esta clase y decide qué hacer con él.
 * Con `crear` deja ya insertada la fila nueva (ABIERTO, sin cobro): quien llama
 * reserva matrícula y cupo, crea el cobro con `claveDePagoDeClase(fila.id)` y lo
 * ancla con `anclarCobroDePago`.
 */
export async function prepararPagoDeClase(admin: SupabaseClient, stripe: Stripe, stripeAccount: string, p: {
  studioId: string; socioId: string | null; email: string | null; sesionId: string;
  contenido: ContenidoPagoClase; terminosHash: string | null; plazaComprobadaEn: Date;
  /** Lo que demuestra que el cobro que ya hubiera es suyo. Sin ello ni se le entrega, ni se cierra, ni se le dice cómo va. */
  titular: Titularidad;
  /** Deja su pago a medias en el banco y empieza otro. Solo con su sesión: por el correo a secas no se cancela el de nadie. */
  abandona?: boolean;
  ahora?: Date;
}): Promise<PreparacionPagoClase> {
  return resolverPagoVivo(admin, stripe, stripeAccount, p) as Promise<PreparacionPagoClase>;
}

/** La página de Stripe que acabamos de caducar: lo que retenía vuelve, con las claves del conciliador (una sola vez). */
export async function soltarLoDeLaPaginaCaducada(admin: SupabaseClient, studioId: string, pagina: Stripe.Checkout.Session): Promise<void> {
  await liberarPlazaPorRef(admin, pagina.id);
  const matricula = plazaDeSesionCaducada({ ...pagina, status: 'expired' });
  if (matricula) await liberarCupoMatriculaUnaVez(admin, matricula.clave, matricula.planId, studioId).catch(() => { /* la devuelve el conciliador */ });
}

/**
 * Va a abrirse el cobro de esta clase por OTRO canal (la página de Stripe, con Bizum): el que tenga vivo aquí se cierra
 * antes, con la regla de `prepararPagoDeClase` cuando el contenido cambia (ya pagado, a medias o sin poder saberlo: no).
 * `null`: ya no queda ninguno que se pueda pagar.
 */
export async function cerrarPagoDeClaseVivo(admin: SupabaseClient, stripe: Stripe, stripeAccount: string, p: {
  studioId: string; socioId: string | null; email: string | null; sesionId: string; titular: Titularidad; abandona?: boolean;
  /** Las filas de otra identidad suya (la de su correo sin cuenta, o la de su ficha). Por defecto, la de quien paga. */
  pagador?: string;
}): Promise<RechazoPagoClase | null> {
  const r = await resolverPagoVivo(admin, stripe, stripeAccount, {
    ...p, soloCerrar: true, terminosHash: null, plazaComprobadaEn: new Date(),
    // Otra vía nunca es el mismo contenido que una fila de tarjeta: no hay nada que reutilizar.
    contenido: { planId: '', codigoDescuentoId: null, spotId: null, importeCentimos: 0, via: 'cs' },
  });
  return r.tipo === 'rechazo' ? r : null;
}

async function resolverPagoVivo(admin: SupabaseClient, stripe: Stripe, stripeAccount: string, p: Parameters<typeof prepararPagoDeClase>[3] & {
  /** No se abre otro: basta con que no quede ninguno vivo. */
  soloCerrar?: boolean;
  pagador?: string;
}): Promise<PreparacionPagoClase | { tipo: 'libre' }> {
  const pagador = p.pagador ?? quienPaga(p.socioId, p.email);
  const ahora = p.ahora ?? new Date();

  for (let vuelta = 0; vuelta < 3; vuelta++) {
    const { data: vivas, error: errLeer } = await admin.from('pagos_clase').select(COLUMNAS)
      .eq('studio_id', p.studioId).eq('pagador', pagador).eq('sesion_id', p.sesionId)
      .in('estado', ['ABIERTO', 'PAGADO']).limit(1);
    if (errLeer) {
      if (sinTabla(errLeer)) return { tipo: 'sin-tabla' };
      return { tipo: 'rechazo', status: 503, codigo: 'error', error: MENSAJE_PAGO_SIN_PREPARAR };
    }
    const fila = ((vivas ?? [])[0] as FilaPagoClase | undefined) ?? null;

    let estadoStripe: string | null | undefined;
    let pi: Stripe.PaymentIntent | null = null;
    let decision = decidirPagoDeClase(fila, p.contenido, ahora.getTime());
    if (decision === 'mirar-stripe' && fila?.payment_intent_id) {
      try {
        pi = await stripe.paymentIntents.retrieve(fila.payment_intent_id, undefined, { stripeAccount });
        estadoStripe = pi.status;
      } catch {
        estadoStripe = null;
      }
      decision = decidirPagoDeClase(fila, p.contenido, ahora.getTime(), estadoStripe);
    }
    let abandona = p.abandona === true;
    // El cobro de otra persona (o de esta, sin demostrarlo): el mismo texto esté como esté. Uno cancelado ya no es de nadie.
    if (fila?.payment_intent_id && estadoStripe !== null && estadoStripe !== 'canceled') {
      // Decidido sin mirar Stripe (ya pagado): quién lo empezó lo dice el cobro.
      if (!pi) pi = await stripe.paymentIntents.retrieve(fila.payment_intent_id, undefined, { stripeAccount }).catch(() => null);
      if (!pi) return { tipo: 'rechazo', status: 503, codigo: 'error', error: MENSAJE_PAGO_ANTERIOR_SIN_COMPROBAR };
      if (!esSuCobro(p.titular, pi)) {
        return { tipo: 'rechazo', status: 409, codigo: CODIGO_PAGO_SIN_DEMOSTRAR, error: MENSAJE_PAGO_SIN_DEMOSTRAR };
      }
      // Suyo por su correo, pero no lo empezó ella: se cierra, también a medias en el banco, y se abre otro. Quien lo
      // empezara conserva su client_secret.
      if (!loEmpezo(p.titular, pi)) {
        abandona = true;
        if (decision === 'reutilizar') decision = 'cancelar-y-crear';
      }
    }
    // Sin ficha, la clave del cobro lleva el navegador, y no se sabe cuál dejó esta fila a medio crear: se cierra y se empieza
    // otra. Retomarla desde otro abriría dos cobros con la misma matrícula retenida.
    if (decision === 'recrear' && !p.socioId) decision = 'cancelar-y-crear';

    switch (decision) {
      case 'en-curso':
        return { tipo: 'rechazo', status: 409, codigo: CODIGO_PAGO_EN_CURSO, error: MENSAJE_PAGO_DE_CLASE_EN_CURSO, ...(fila?.payment_intent_id ? { pi: fila.payment_intent_id } : {}) };
      case 'a-medias':
        if (abandona && fila?.payment_intent_id) {
          const dejado = await abandonarPagoDeClase(admin, stripe, stripeAccount, p.studioId, fila.payment_intent_id);
          if (dejado === 'cerrado') continue;
          return dejado === 'pagado'
            ? { tipo: 'rechazo', status: 409, codigo: CODIGO_PAGO_EN_CURSO, error: MENSAJE_PAGO_DE_CLASE_EN_CURSO, pi: fila.payment_intent_id }
            : { tipo: 'rechazo', status: 503, codigo: 'error', error: MENSAJE_PAGO_DE_PANTALLA_SIN_CERRAR };
        }
        // Un 3DS a medias NO es «pago hecho»: sin `pi`, la pantalla no se pone a esperar una plaza que nadie ha pagado.
        return { tipo: 'rechazo', status: 409, codigo: CODIGO_PAGO_A_MEDIAS, error: MENSAJE_PAGO_DE_CLASE_A_MEDIAS };
      case 'preparandose':
        return { tipo: 'rechazo', status: 409, codigo: 'pago-preparandose', error: MENSAJE_PAGO_PREPARANDOSE };
      case 'no-se-sabe':
        return { tipo: 'rechazo', status: 503, codigo: 'error', error: MENSAJE_PAGO_ANTERIOR_SIN_COMPROBAR };
      case 'reutilizar':
        if (fila && pi) return { tipo: 'reutilizar', fila, pi };
        return { tipo: 'rechazo', status: 503, codigo: 'error', error: MENSAJE_PAGO_SIN_PREPARAR };
      case 'recrear':
        if (fila) return { tipo: 'recrear', fila };
        break;
      case 'cancelar-y-crear': {
        if (!fila) break;
        const cerrado = await cerrarPagoAnterior(admin, stripe, stripeAccount, p.studioId, fila, pi);
        if (cerrado !== 'cerrado') {
          return cerrado === 'pagado'
            ? { tipo: 'rechazo', status: 409, codigo: CODIGO_PAGO_EN_CURSO, error: MENSAJE_PAGO_DE_CLASE_EN_CURSO, ...(fila.payment_intent_id ? { pi: fila.payment_intent_id } : {}) }
            : { tipo: 'rechazo', status: 503, codigo: 'error', error: MENSAJE_PAGO_ANTERIOR_SIN_CERRAR };
        }
        // Cerrado: la siguiente vuelta ya no lo ve vivo y crea uno nuevo.
        continue;
      }
      case 'crear':
      default:
        break;
    }

    if (p.soloCerrar) return { tipo: 'libre' };
    // Crear: la fila nueva, sin cobro todavía. El índice único hace que dos peticiones a
    // la vez no puedan crear dos: la segunda choca (23505) y vuelve a leer.
    const id = `pc-${globalThis.crypto.randomUUID()}`;
    const { data: creada, error: errCrear } = await admin.from('pagos_clase').insert({
      id, studio_id: p.studioId, pagador, socio_id: p.socioId, sesion_id: p.sesionId,
      plan_id: p.contenido.planId, spot_id: p.contenido.spotId, codigo_descuento_id: p.contenido.codigoDescuentoId,
      importe_centimos: p.contenido.importeCentimos, terminos_hash: p.terminosHash,
      plaza_comprobada_en: p.plazaComprobadaEn.toISOString(), estado: 'ABIERTO',
    }).select(COLUMNAS).single();
    if (!errCrear && creada) return { tipo: 'crear', fila: creada as FilaPagoClase };
    if (sinTabla(errCrear)) return { tipo: 'sin-tabla' };
    if (errCrear?.code !== '23505') {
      return { tipo: 'rechazo', status: 503, codigo: 'error', error: MENSAJE_PAGO_SIN_PREPARAR };
    }
    // Otra petición la ha creado a la vez: se vuelve a leer y se decide sobre ella.
  }
  return { tipo: 'rechazo', status: 409, codigo: 'pago-preparandose', error: MENSAJE_PAGO_PREPARANDOSE };
}

/**
 * Cierra un pago de clase ABIERTO por su id, con el criterio de `cerrarPagoAnterior`: solo si Stripe confirma que
 * su cobro está cancelado (si se está pagando o ya se pagó, `pagado`). Una fila sin cobro de menos de
 * `SEGUNDOS_PREPARANDOSE` es la de otra petición que lo está creando ahora: `pagado` (no se toca).
 * P07: lo usa la puerta de la clase de prueba, para que una prueba abandonada en otra clase no la bloquee.
 */
export async function cerrarPagoDeClaseAbierto(
  admin: SupabaseClient, stripe: Stripe, stripeAccount: string, studioId: string, filaId: string,
): Promise<'cerrado' | 'pagado' | 'no-se-sabe'> {
  const { data, error } = await admin.from('pagos_clase').select(COLUMNAS).eq('id', filaId).eq('studio_id', studioId).maybeSingle();
  if (error) return 'no-se-sabe';
  const fila = data as FilaPagoClase | null;
  if (!fila || (fila.estado !== 'ABIERTO' && fila.estado !== 'PAGADO')) return 'cerrado';
  if (fila.estado === 'PAGADO') return 'pagado';
  if (!fila.payment_intent_id && Date.now() - new Date(fila.creado_en).getTime() < SEGUNDOS_PREPARANDOSE * 1000) return 'pagado';
  return cerrarPagoAnterior(admin, stripe, stripeAccount, studioId, fila, null);
}

/**
 * Deja el pago de una clase que está a medias en la verificación del banco: quien lo tenía en pantalla ha vuelto atrás
 * (`pago-en-pantalla-servidor.ts` ya ha comprobado que es SUYO). Cancela ESE cobro y, solo si Stripe confirma
 * `canceled`, cierra su fila y devuelve lo que retenía. Si el banco lo aprueba después, el cobro falla: nunca dos.
 *
 * Sin clave de idempotencia: cancelar dos veces el mismo cobro no hace nada más, y con ella un fallo pasajero de Stripe
 * se repetiría 24 h (guarda también los errores) y no podría volver a pagar en todo el día.
 */
export async function abandonarPagoDeClase(
  admin: SupabaseClient, stripe: Stripe, stripeAccount: string, studioId: string, piId: string,
): Promise<'cerrado' | 'pagado' | 'no-se-sabe'> {
  let pi: Stripe.PaymentIntent | null = null;
  try {
    pi = await stripe.paymentIntents.cancel(piId, { cancellation_reason: 'requested_by_customer' }, { stripeAccount });
  } catch {
    // Lo normal es que se acabe de aprobar: se vuelve a mirar.
    try { pi = await stripe.paymentIntents.retrieve(piId, undefined, { stripeAccount }); } catch { pi = null; }
  }
  if (!pi) return 'no-se-sabe';
  if (pi.status !== 'canceled') return comoQuedoSinCancelar(pi.status);

  const { data, error } = await admin.from('pagos_clase').select(COLUMNAS).eq('payment_intent_id', piId).eq('studio_id', studioId).maybeSingle();
  if (error && !sinTabla(error)) return 'no-se-sabe';
  const fila = data as FilaPagoClase | null;
  if (fila?.estado === 'ABIERTO') return cerrarPagoAnterior(admin, stripe, stripeAccount, studioId, fila, pi);
  // Sin fila abierta (la tabla aún no existe, o ya la cerró el conciliador): lo retenido vuelve igual, con sus claves «una vez».
  await soltarLoRetenido(admin, studioId, pi, null);
  return 'cerrado';
}

/**
 * Cancela el cobro de un pago anterior (otro contenido) y da la fila por CANCELADA.
 * Solo si Stripe confirma `canceled`: un cobro que se acaba de pagar NO se toca.
 * Devuelve lo retenido (plaza de etapa y matrícula gratis) con las mismas claves que
 * el conciliador: una sola vez.
 */
async function cerrarPagoAnterior(
  admin: SupabaseClient, stripe: Stripe, stripeAccount: string, studioId: string,
  fila: FilaPagoClase, conocido: Stripe.PaymentIntent | null,
): Promise<'cerrado' | 'pagado' | 'no-se-sabe'> {
  let cancelado: Stripe.PaymentIntent | null = null;
  if (fila.payment_intent_id) {
    if (conocido?.status === 'canceled') {
      cancelado = conocido;
    } else {
      try {
        // Sin clave fija, por lo mismo que `abandonarPagoDeClase`: un fallo pasajero de Stripe se repetiría 24 h.
        cancelado = await stripe.paymentIntents.cancel(fila.payment_intent_id, { cancellation_reason: 'requested_by_customer' }, { stripeAccount });
      } catch {
        try { cancelado = await stripe.paymentIntents.retrieve(fila.payment_intent_id, undefined, { stripeAccount }); } catch { cancelado = null; }
      }
      if (!cancelado) return 'no-se-sabe';
      if (cancelado.status !== 'canceled') {
        return comoQuedoSinCancelar(cancelado.status);
      }
    }
  }
  const { error } = await admin.rpc('registrar_resultado_pago_clase', {
    p_id: fila.id, p_studio_id: studioId, p_estado: 'CANCELADO',
  });
  if (error) return 'no-se-sabe';
  // Sin cobro no hay metadata de la que leer la matrícula retenida: la dice la fila (misma clave «una vez»).
  if (!cancelado && fila.cupo_matricula) {
    await liberarCupoMatriculaUnaVez(admin, claveMatriculaDePagoClase(fila.id), fila.plan_id, studioId).catch((e: unknown) => {
      // Mismo criterio que la rama con cobro de abajo: no tumba el cierre, pero no se calla.
      Sentry.captureException(e instanceof Error ? e : new Error('liberar matrícula del pago de clase sin cobro'), {
        level: 'warning', tags: { modulo: 'pago-de-clase', paso: 'cancelar-anterior' }, extra: { studioId, pagoClaseId: fila.id },
      });
    });
  }
  if (cancelado) await soltarLoRetenido(admin, studioId, cancelado, fila.id);
  else await liberarPlazasSinCobroDe(admin, studioId, claveDePagoDeClase(fila.id));
  return 'cerrado';
}

/** Lo que retenía un cobro YA cancelado (plaza de etapa y matrícula gratis), con las claves del conciliador: una sola vez. */
async function soltarLoRetenido(admin: SupabaseClient, studioId: string, cancelado: Stripe.PaymentIntent, pagoClaseId: string | null): Promise<void> {
  await liberarPlazaPorRef(admin, cancelado.id);
  const matricula = plazaDePICancelado(cancelado);
  if (!matricula) return;
  try {
    await liberarCupoMatriculaUnaVez(admin, matricula.clave, matricula.planId, studioId);
  } catch (e) {
    // Nada anotado: el conciliador la devuelve al ver el PI cancelado con la marca.
    Sentry.captureException(e instanceof Error ? e : new Error('liberar matrícula del pago de clase anterior'), {
      level: 'warning', tags: { modulo: 'pago-de-clase', paso: 'cancelar-anterior' }, extra: { studioId, pagoClaseId, paymentIntentId: cancelado.id },
    });
  }
}

/**
 * Se le vuelve a entregar el mismo cobro (reabrió la hoja): la plaza se acaba de comprobar y el reloj del abandono
 * empieza de nuevo (el barrido cuenta desde `actualizado_en`, no desde que se creó). Best-effort: si falla, como mucho
 * el barrido lo cancela antes de tiempo y el siguiente intento abre otro.
 */
export async function renovarEntregaDePago(admin: SupabaseClient, filaId: string, plazaComprobadaEn: Date): Promise<void> {
  const ahora = new Date().toISOString();
  const { error } = await admin.from('pagos_clase')
    .update({ actualizado_en: ahora, plaza_comprobada_en: plazaComprobadaEn.toISOString() })
    .eq('id', filaId).eq('estado', 'ABIERTO');
  if (error) {
    Sentry.captureException(new Error(`renovar la entrega del pago de clase: ${error.message}`), {
      level: 'warning', tags: { modulo: 'pago-de-clase', paso: 'reutilizar' }, extra: { pagoClaseId: filaId },
    });
  }
}

/** Lo que se reservó al crear la fila: la matrícula de ESTE pago (para no volver a gastarla al recrear). */
export async function anotarMatriculaDePago(admin: SupabaseClient, filaId: string, matriculaCentimos: number, cupo: boolean): Promise<void> {
  const { error } = await admin.from('pagos_clase').update({
    matricula_centimos: matriculaCentimos, cupo_matricula: cupo, actualizado_en: new Date().toISOString(),
  }).eq('id', filaId).eq('estado', 'ABIERTO').is('payment_intent_id', null);
  if (error) {
    Sentry.captureException(new Error(`anotar matrícula del pago de clase: ${error.message}`), {
      level: 'warning', tags: { modulo: 'pago-de-clase', paso: 'matricula' }, extra: { pagoClaseId: filaId },
    });
  }
}

/**
 * Ancla el cobro de Stripe a la fila (compare-and-set): donde no tenía cobro, o tenía
 * ESTE, o el `anterior` (un cobro cancelado que el bucle de la ruta sustituyó por otro
 * con una clave derivada). `false`: la fila ya no es de este cobro (otra pestaña, o la
 * cerró otra petición): quien llama no entrega este client_secret.
 */
export async function anclarCobroDePago(
  admin: SupabaseClient, filaId: string, piId: string, anterior: string | null,
): Promise<boolean> {
  const permitidos = [piId, ...(anterior && anterior !== piId ? [anterior] : [])];
  const { data, error } = await admin.from('pagos_clase')
    .update({ payment_intent_id: piId, referencia_stripe: piId, actualizado_en: new Date().toISOString() })
    .eq('id', filaId).eq('estado', 'ABIERTO')
    .or(`payment_intent_id.is.null,payment_intent_id.in.(${permitidos.join(',')})`)
    .select('id');
  if (error) return false;
  return (data?.length ?? 0) === 1;
}
