import 'server-only';
import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
import {
  decidirCompraPlan, MARCA_LISTA_DE_ESPERA, MENSAJE_COMPRA_A_MEDIAS, MENSAJE_COMPRA_EN_CURSO, MENSAJE_COMPRA_PREPARANDOSE, MENSAJE_OTRO_BONO_A_MEDIAS, MENSAJE_OTRO_BONO_EN_CURSO,
  type ContenidoCompraPlan, type FilaCompraPlan, type LecturaCobro,
} from '@/lib/billing/compra-plan-abierta';
import { quienPaga } from '@/lib/billing/clave-checkout-embebido';
import { idsDe } from '@/lib/billing/ids-compra';
import { plazaDePICancelado } from '@/lib/billing/cupo-matricula-abandonado';
import { liberarCupoMatriculaUnaVez } from '@/lib/billing/matricula-online';
import { liberarPlazaPorRef } from '@/lib/opening/cupo';
import { CODIGO_PAGO_EN_CURSO } from '@/lib/billing/pago-en-curso';
import {
  CODIGO_PAGO_A_MEDIAS, comoQuedoSinCancelar, MENSAJE_PAGO_ANTERIOR_SIN_CERRAR, MENSAJE_PAGO_ANTERIOR_SIN_COMPROBAR, MENSAJE_PAGO_SIN_PREPARAR,
} from '@/lib/billing/pago-de-clase';
import { esTablaQueFalta } from '@/lib/db/tabla-que-falta';
import { decidirPagoAnterior, queHacerConCobroRepetido } from '@/lib/billing/pago-anterior';
import { piDeClientSecret } from '@/lib/billing/estado-pago-publico';
import { devolucionDelCobro, MENSAJE_DEVOLUCION_SIN_CONFIRMAR } from '@/lib/billing/devolucion-del-pago';
import { sesionNoExisteEnStripe } from '@/lib/billing/pago-online-al-cobrar-a-mano';

// ─────────────────────────────────────────────────────────────────────────────
// El dueño de «la compra abierta de un plan sin clase». La regla está en
// `compra-plan-abierta.ts`; aquí la base de datos y Stripe. Mismo esquema que
// `pago-de-clase-servidor.ts` (P06).
//
// ⚠️ Si la tabla todavía no existe (código desplegado antes que la migración
// 20261219163000), devuelve `sin-tabla` y la ruta cobra como antes: nadie se
// queda sin poder pagar por el orden de despliegue.
// ─────────────────────────────────────────────────────────────────────────────

const TABLA = 'compras_plan_abiertas';
const COLUMNAS = 'id, estado, plan_id, codigo_descuento_id, importe_centimos, terminos_hash, payment_intent_id, creado_en, actualizado_en';

/** Un cobro pagado que sigue sin entregar pasado este tiempo bloquea la compra: se avisa (no se cierra solo). */
const SEGUNDOS_AVISO_SIN_ENTREGAR = 3600;

export type PreparacionCompraPlan =
  | { tipo: 'crear'; fila: FilaCompraPlan }
  | { tipo: 'reutilizar'; fila: FilaCompraPlan; pi: Stripe.PaymentIntent }
  /** `yaPagada`: ese plan ya está pagado o pagándose; reintentar no es la salida. */
  | RechazoCompra
  | { tipo: 'sin-tabla' };
type RechazoCompra = { tipo: 'rechazo'; status: 409 | 503; codigo: string; error: string; yaPagada?: true };

const NO_SE_PUDO = MENSAJE_PAGO_SIN_PREPARAR;

/** ¿El webhook ya entregó este cobro? Su recibo, con el id que deriva del cobro (`idsDe`). */
async function cobroEntregado(admin: SupabaseClient, studioId: string, piId: string): Promise<boolean | null> {
  const { data, error } = await admin.from('recibos').select('id').eq('id', idsDe(piId).reciboId).eq('studio_id', studioId).maybeSingle();
  if (error) return null;
  return !!data;
}

/**
 * Busca la compra viva de esta persona y este plan y decide qué hacer con ella. Con `crear` deja
 * insertada la fila nueva (ABIERTA, sin cobro): quien llama crea el cobro con
 * `claveDeCompraPlan(fila.id)` y lo ancla con `anclarCobroDeCompra`.
 */
export async function prepararCompraDePlan(admin: SupabaseClient, stripe: Stripe, stripeAccount: string, p: {
  studioId: string; socioId: string | null; email: string | null; contenido: ContenidoCompraPlan;
  /** Vuelve a pulsar «Pagar» y deja el que quedó a medias en su banco. Solo con su sesión, como en el pago de una clase. */
  abandona?: boolean;
  /** Es el bono con el que va a apuntarse a la lista de espera de esta clase. */
  esperaDeSesionId?: string | null;
  ahora?: Date;
}): Promise<PreparacionCompraPlan> {
  const pagador = quienPaga(p.socioId, p.email);
  const ahora = p.ahora ?? new Date();
  if (p.esperaDeSesionId && p.socioId) {
    const corta = await cerrarOtroBonoEmpezado(admin, stripe, stripeAccount, {
      studioId: p.studioId, pagador, planId: p.contenido.planId, abandona: p.abandona === true, ahora,
    });
    if (corta) return corta;
  }

  for (let vuelta = 0; vuelta < 3; vuelta++) {
    const { data: vivas, error: errLeer } = await admin.from(TABLA).select(COLUMNAS)
      .eq('studio_id', p.studioId).eq('pagador', pagador).eq('plan_id', p.contenido.planId)
      .eq('estado', 'ABIERTA').limit(1);
    if (errLeer) {
      if (esTablaQueFalta(errLeer)) return { tipo: 'sin-tabla' };
      return { tipo: 'rechazo', status: 503, codigo: 'error', error: NO_SE_PUDO };
    }
    const fila = ((vivas ?? [])[0] as FilaCompraPlan | undefined) ?? null;

    const cobro: LecturaCobro = {};
    let pi: Stripe.PaymentIntent | null = null;
    let devolucionDudosa = false;
    let decision = decidirCompraPlan(fila, p.contenido, ahora.getTime(), cobro);
    if (decision === 'mirar-stripe' && fila?.payment_intent_id) {
      try {
        pi = await stripe.paymentIntents.retrieve(fila.payment_intent_id, { expand: ['latest_charge'] }, { stripeAccount });
        cobro.estado = pi.status;
        const devolucion = await devolucionDelCobro(stripe, stripeAccount, pi);
        cobro.reembolsado = devolucion === 'devuelto';
        devolucionDudosa = devolucion === 'no-se-sabe';
      } catch {
        cobro.estado = null;
      }
      decision = decidirCompraPlan(fila, p.contenido, ahora.getTime(), cobro);
    }
    if (decision === 'mirar-entrega' && fila?.payment_intent_id) {
      cobro.entregado = await cobroEntregado(admin, p.studioId, fila.payment_intent_id);
      decision = decidirCompraPlan(fila, p.contenido, ahora.getTime(), cobro);
    }

    // Lo deja: se cancela ESE cobro y se abre otro solo si Stripe confirma que está cancelado.
    if (decision === 'a-medias' && p.abandona && p.socioId && pi) decision = 'cancelar-y-crear';
    switch (decision) {
      case 'en-curso':
        // Sin entregar y con el reembolso sin completar: ni «ya has pagado» ni otro cobro.
        if (devolucionDudosa) return { tipo: 'rechazo', status: 503, codigo: 'error', error: MENSAJE_DEVOLUCION_SIN_CONFIRMAR };
        if (pi) avisarSiSigueSinEntregar(pi, p.studioId, fila?.id, ahora);
        return { tipo: 'rechazo', status: 409, codigo: CODIGO_PAGO_EN_CURSO, error: MENSAJE_COMPRA_EN_CURSO, yaPagada: true };
      case 'a-medias':
        return { tipo: 'rechazo', status: 409, codigo: CODIGO_PAGO_A_MEDIAS, error: MENSAJE_COMPRA_A_MEDIAS };
      case 'preparandose':
        return { tipo: 'rechazo', status: 409, codigo: 'pago-preparandose', error: MENSAJE_COMPRA_PREPARANDOSE };
      case 'no-se-sabe':
        return { tipo: 'rechazo', status: 503, codigo: 'error', error: MENSAJE_PAGO_ANTERIOR_SIN_COMPROBAR };
      case 'reutilizar':
        if (fila && pi) {
          // Lo empezó en la tienda, o para la espera de otra clase, y ahora es el de esta: sin su marca, al elegir otro bono o
          // pagar esta clase no se cerraría.
          if (p.esperaDeSesionId && pi.metadata?.[MARCA_LISTA_DE_ESPERA] !== p.esperaDeSesionId) {
            try {
              await stripe.paymentIntents.update(pi.id, { metadata: { [MARCA_LISTA_DE_ESPERA]: p.esperaDeSesionId } }, { stripeAccount });
            } catch { return { tipo: 'rechazo', status: 503, codigo: 'error', error: NO_SE_PUDO }; }
          }
          await renovarEntregaDeCompra(admin, fila.id);
          return { tipo: 'reutilizar', fila, pi };
        }
        return { tipo: 'rechazo', status: 503, codigo: 'error', error: NO_SE_PUDO };
      case 'cerrar-y-crear':
      case 'cancelar-y-crear': {
        if (!fila) break;
        const cerrado = await cerrarCompraAnterior(admin, stripe, stripeAccount, p.studioId, fila, decision === 'cancelar-y-crear' ? pi : null);
        if (cerrado === 'pagado') return { tipo: 'rechazo', status: 409, codigo: CODIGO_PAGO_EN_CURSO, error: MENSAJE_COMPRA_EN_CURSO, yaPagada: true };
        if (cerrado === 'no-se-sabe') {
          return { tipo: 'rechazo', status: 503, codigo: 'error', error: MENSAJE_PAGO_ANTERIOR_SIN_CERRAR };
        }
        // Cerrada: la siguiente vuelta ya no la ve viva y crea otra.
        continue;
      }
      case 'crear':
      default:
        break;
    }

    // Crear: la fila nueva, sin cobro todavía. El índice único hace que dos peticiones a la
    // vez no puedan crear dos: la segunda choca (23505) y vuelve a leer.
    const id = `cpa-${globalThis.crypto.randomUUID()}`;
    const { data: creada, error: errCrear } = await admin.from(TABLA).insert({
      id, studio_id: p.studioId, pagador, socio_id: p.socioId, plan_id: p.contenido.planId,
      codigo_descuento_id: p.contenido.codigoDescuentoId, importe_centimos: p.contenido.importeCentimos,
      terminos_hash: p.contenido.terminosHash, estado: 'ABIERTA',
      creado_en: ahora.toISOString(), actualizado_en: ahora.toISOString(),
    }).select(COLUMNAS).single();
    if (!errCrear && creada) return { tipo: 'crear', fila: creada as FilaCompraPlan };
    if (esTablaQueFalta(errCrear)) return { tipo: 'sin-tabla' };
    if (errCrear?.code !== '23505') return { tipo: 'rechazo', status: 503, codigo: 'error', error: NO_SE_PUDO };
    // Otra petición la ha creado a la vez: se vuelve a leer y se decide sobre ella.
  }
  return { tipo: 'rechazo', status: 409, codigo: 'pago-preparandose', error: MENSAJE_COMPRA_PREPARANDOSE };
}

/**
 * Pagado y sin recibo pasada una hora: la entrega falló y esta socia no puede volver a comprar.
 * No se cierra sola (sería el doble cobro): lo resuelve el estudio o soporte.
 */
function avisarSiSigueSinEntregar(pi: Stripe.PaymentIntent, studioId: string, compraId: string | undefined, ahora: Date): void {
  if (pi.status !== 'succeeded' || ahora.getTime() / 1000 - pi.created <= SEGUNDOS_AVISO_SIN_ENTREGAR) return;
  Sentry.captureMessage('[compra-plan-abierta] cobro pagado sin entregar bloquea la compra', {
    level: 'warning', tags: { modulo: 'compra-plan-abierta', paso: 'sin-entregar' },
    extra: { studioId, compraId, paymentIntentId: pi.id },
  });
}

/**
 * Para apuntarse a una lista de espera hace falta UN bono. Si empezó otro (el A, y ahora elige el B; o la app se recargó
 * mientras confirmaba el A en su banco), los dos se podían completar: la compra viva es por plan y el A no se miraba. Se
 * cierra antes, y si ya está pagado y sin entregar, no se abre otro. `null`: se puede seguir.
 *
 * Solo sus compras (la ficha sale de su sesión) y solo las que empezó para una lista de espera (`MARCA_LISTA_DE_ESPERA`): en
 * la tienda, dos bonos distintos son dos compras y conviven.
 *
 * `soloDe`: al revés, se ha liberado una plaza y va a pagar ESA clase; se cierra solo el bono que empezó para su espera.
 */
async function cerrarOtroBonoEmpezado(admin: SupabaseClient, stripe: Stripe, stripeAccount: string, p: {
  studioId: string; pagador: string; planId: string | null; soloDe?: string; abandona: boolean; ahora: Date;
}): Promise<RechazoCompra | null> {
  const rechazo = (status: 409 | 503, codigo: string, error: string): RechazoCompra => ({ tipo: 'rechazo', status, codigo, error });
  const { data, error } = await admin.from(TABLA).select(COLUMNAS)
    .eq('studio_id', p.studioId).eq('pagador', p.pagador).eq('estado', 'ABIERTA')
    .order('creado_en', { ascending: false }).limit(20);
  if (error) return esTablaQueFalta(error) ? null : rechazo(503, 'error', NO_SE_PUDO);
  const otras = ((data ?? []) as FilaCompraPlan[]).filter(f => f.plan_id !== p.planId && f.payment_intent_id);
  // A la vez: quien compra a menudo tiene varias filas, y esto va delante de cada pago.
  const cobros = await Promise.all(otras.map(f => stripe.paymentIntents
    .retrieve(f.payment_intent_id!, { expand: ['latest_charge'] }, { stripeAccount })
    .catch((e: unknown) => (sesionNoExisteEnStripe(e) ? 'no-existe' as const : null))));
  if (cobros.includes(null)) return rechazo(503, 'error', MENSAJE_PAGO_ANTERIOR_SIN_COMPROBAR);
  for (const [i, fila] of otras.entries()) {
    const pi = cobros[i];
    if (!pi || pi === 'no-existe') continue;
    const esperaDe = pi.metadata?.[MARCA_LISTA_DE_ESPERA];
    if (!esperaDe || (p.soloDe && esperaDe !== p.soloDe)) continue;
    const como = queHacerConCobroRepetido(pi.status, { creadoEnSeg: pi.created, ahora: p.ahora });
    if (como === 'nuevo') continue;
    if (como === 'no-se-sabe') return rechazo(503, 'error', MENSAJE_PAGO_ANTERIOR_SIN_COMPROBAR);
    if (como === 'pagado') {
      // Sin límite de tiempo, como con el mismo plan: pagado (o cobrándose) y sin entregar, otro cobro sería el doble cobro.
      const entregado = await cobroEntregado(admin, p.studioId, pi.id);
      if (entregado === null) return rechazo(503, 'error', MENSAJE_PAGO_ANTERIOR_SIN_COMPROBAR);
      if (entregado) continue;
      const devolucion = await devolucionDelCobro(stripe, stripeAccount, pi);
      if (devolucion === 'devuelto') continue;
      if (devolucion === 'no-se-sabe') return rechazo(503, 'error', MENSAJE_DEVOLUCION_SIN_CONFIRMAR);
      avisarSiSigueSinEntregar(pi, p.studioId, fila.id, p.ahora);
      return { ...rechazo(409, CODIGO_PAGO_EN_CURSO, MENSAJE_OTRO_BONO_EN_CURSO), yaPagada: true };
    }
    if (como === 'en-curso' && !p.abandona) return rechazo(409, CODIGO_PAGO_A_MEDIAS, MENSAJE_OTRO_BONO_A_MEDIAS);
    const cerrado = await cerrarCompraAnterior(admin, stripe, stripeAccount, p.studioId, fila, pi);
    if (cerrado === 'pagado') return { ...rechazo(409, CODIGO_PAGO_EN_CURSO, MENSAJE_OTRO_BONO_EN_CURSO), yaPagada: true };
    if (cerrado === 'no-se-sabe') return rechazo(503, 'error', MENSAJE_PAGO_ANTERIOR_SIN_CERRAR);
  }
  return null;
}

/**
 * Va a pagar una clase (con tarjeta o con Bizum): el bono que empezó para apuntarse a SU lista de espera se cierra antes.
 * Con `planId`, va a apuntarse con ESE bono: se cierra cualquier otro que empezara para una lista de espera.
 */
export async function cerrarBonoDeSuEspera(admin: SupabaseClient, stripe: Stripe, stripeAccount: string, p: {
  studioId: string; socioId: string; abandona: boolean;
} & ({ sesionId: string } | { planId: string })): Promise<RechazoCompra | null> {
  return cerrarOtroBonoEmpezado(admin, stripe, stripeAccount, {
    studioId: p.studioId, pagador: quienPaga(p.socioId, null), abandona: p.abandona, ahora: new Date(),
    ...('sesionId' in p ? { planId: null, soloDe: p.sesionId } : { planId: p.planId }),
  });
}

/**
 * La pantalla trae un cobro que Stripe dio por cerrado y vuelve a pedir pagar ese plan: ¿otra compra de la misma
 * persona y plan, abierta desde entonces, ya se pagó o se está pagando? Si es así no se crea otro cobro, esté o no
 * entregada (entregada, su fila ya no está viva y `prepararCompraDePlan` abriría una nueva). Comprar otro bono a
 * propósito sigue pudiéndose: esa petición no trae el cobro cerrado.
 */
export async function pagadaTrasCobroCerrado(admin: SupabaseClient, stripe: Stripe, stripeAccount: string, p: {
  studioId: string; socioId: string; email: string | null; planId: string; secreto: string;
}): Promise<'si' | 'no' | 'no-se-sabe'> {
  const piId = piDeClientSecret(p.secreto);
  if (!piId) return 'no';
  let cerrado: Stripe.PaymentIntent;
  try {
    cerrado = await stripe.paymentIntents.retrieve(piId, undefined, { stripeAccount });
  } catch (e) {
    return sesionNoExisteEnStripe(e) ? 'no' : 'no-se-sabe';
  }
  // Solo el cobro de ESTA persona y ESTE plan, con su secreto, y de verdad cancelado.
  const intento = { studioId: p.studioId, sesionId: null, socioId: p.socioId, socioEmail: p.email };
  // `ya-cancelado` también sale para otro pagador con el secreto en pantalla: aquí tiene que ser la misma persona.
  if (cerrado.metadata?.socioId !== p.socioId || cerrado.metadata?.planId !== p.planId) return 'no';
  if (decidirPagoAnterior(cerrado, p.secreto, intento) !== 'ya-cancelado') return 'no';
  const { data, error } = await admin.from(TABLA).select('payment_intent_id')
    .eq('studio_id', p.studioId).eq('pagador', quienPaga(p.socioId, p.email)).eq('plan_id', p.planId)
    // La compra que lo sustituyó es posterior a él (margen por el desfase entre los dos relojes).
    .gte('creado_en', new Date((cerrado.created - 5) * 1000).toISOString())
    .order('creado_en', { ascending: false }).limit(5);
  if (error) return esTablaQueFalta(error) ? 'no' : 'no-se-sabe';
  for (const fila of (data ?? []) as { payment_intent_id: string | null }[]) {
    if (!fila.payment_intent_id || fila.payment_intent_id === cerrado.id) continue;
    try {
      const otro = await stripe.paymentIntents.retrieve(fila.payment_intent_id, { expand: ['latest_charge'] }, { stripeAccount });
      const devolucion = await devolucionDelCobro(stripe, stripeAccount, otro);
      if (devolucion === 'no-se-sabe') return 'no-se-sabe';
      if (queHacerConCobroRepetido(otro.status, { reembolsado: devolucion === 'devuelto' }) === 'pagado') return 'si';
    } catch {
      return 'no-se-sabe';
    }
  }
  return 'no';
}

/**
 * Cierra la compra anterior. Con `aCancelar` (otro contenido o 3DS abandonado), antes cancela su cobro y solo
 * cierra si Stripe confirma `canceled`: un cobro que se acaba de pagar NO se toca (`pagado`). Devuelve lo que
 * ese cobro retenía (plaza de etapa y matrícula gratis) con las claves del conciliador: una sola vez.
 */
export async function cerrarCompraAnterior(
  admin: SupabaseClient, stripe: Stripe, stripeAccount: string, studioId: string,
  fila: FilaCompraPlan, aCancelar: Stripe.PaymentIntent | null,
): Promise<'cerrado' | 'pagado' | 'no-se-sabe'> {
  let cancelado: Stripe.PaymentIntent | null = null;
  if (aCancelar) {
    try {
      // Sin clave fija, como en `abandonarPagoDeClase`: cancelar dos veces el mismo cobro no hace nada más, y con ella un
      // fallo pasajero de Stripe se repetiría 24 h y no podría volver a comprarlo en todo el día.
      cancelado = await stripe.paymentIntents.cancel(aCancelar.id, { cancellation_reason: 'requested_by_customer' }, { stripeAccount });
    } catch {
      try { cancelado = await stripe.paymentIntents.retrieve(aCancelar.id, undefined, { stripeAccount }); } catch { cancelado = null; }
    }
    if (!cancelado) return 'no-se-sabe';
    if (cancelado.status !== 'canceled') return comoQuedoSinCancelar(cancelado.status);
  }
  // Compare-and-set: solo si sigue ABIERTA con el mismo cobro (otra petición pudo cerrarla o anclar otro).
  let q = admin.from(TABLA).update({ estado: 'CERRADA', actualizado_en: new Date().toISOString() })
    .eq('id', fila.id).eq('studio_id', studioId).eq('estado', 'ABIERTA');
  q = fila.payment_intent_id ? q.eq('payment_intent_id', fila.payment_intent_id) : q.is('payment_intent_id', null);
  const { error } = await q;
  if (error) return 'no-se-sabe';
  if (cancelado) {
    await liberarPlazaPorRef(admin, cancelado.id);
    const matricula = plazaDePICancelado(cancelado);
    if (matricula) {
      try {
        await liberarCupoMatriculaUnaVez(admin, matricula.clave, matricula.planId, studioId);
      } catch (e) {
        // Nada anotado: el conciliador la devuelve al ver el PI cancelado con la marca.
        Sentry.captureException(e instanceof Error ? e : new Error('liberar matrícula de la compra anterior'), {
          level: 'warning', tags: { modulo: 'compra-plan-abierta', paso: 'cancelar-anterior' }, extra: { studioId, compraId: fila.id },
        });
      }
    }
  }
  return 'cerrado';
}

/** Se le vuelve a entregar el mismo cobro: el reloj del 3DS abandonado empieza de nuevo. Best-effort. */
async function renovarEntregaDeCompra(admin: SupabaseClient, filaId: string): Promise<void> {
  const { error } = await admin.from(TABLA).update({ actualizado_en: new Date().toISOString() }).eq('id', filaId).eq('estado', 'ABIERTA');
  if (error) console.error('[compra-plan-abierta] no se pudo renovar la entrega', filaId, error.message);
}

/** Ancla el cobro a SU fila (compare-and-set). `false`: la fila ya no es de este cobro y su client_secret no se da. */
export async function anclarCobroDeCompra(admin: SupabaseClient, filaId: string, piId: string): Promise<boolean> {
  const { data, error } = await admin.from(TABLA)
    .update({ payment_intent_id: piId, actualizado_en: new Date().toISOString() })
    .eq('id', filaId).eq('estado', 'ABIERTA')
    .or(`payment_intent_id.is.null,payment_intent_id.eq.${piId}`)
    .select('id');
  if (error) return false;
  return (data?.length ?? 0) === 1;
}

/** Si esta compra no llega a tener cobro, su fila se cierra: el siguiente intento abre otra limpia. */
export async function cerrarCompraSinCobro(admin: SupabaseClient, filaId: string): Promise<void> {
  const { error } = await admin.from(TABLA)
    .update({ estado: 'CERRADA', actualizado_en: new Date().toISOString() })
    .eq('id', filaId).eq('estado', 'ABIERTA').is('payment_intent_id', null);
  if (error) console.error('[compra-plan-abierta] no se pudo cerrar la compra sin cobro', filaId, error.message);
}
