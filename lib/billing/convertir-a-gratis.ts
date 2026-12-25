import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import Stripe from 'stripe';
import * as Sentry from '@sentry/nextjs';
// Rutas relativas: lo importan crons que también se cargan en `node --test`.
import { encendidaPara } from '../interruptor-por-estudio.ts';
import { ESTADOS_VIVOS, leerPagosDelCliente, type SuscripcionPrevia } from './checkout-saas-previo.ts';
import { accesoProducto } from './entitlements.ts';
import { conLaPrimeraFactura, primerPagoSinConfirmar } from './pago-pendiente.ts';
import { ESTADO_GRATIS, ESTADO_GRATIS_CERRADO, empiezaDeCeroAlConvertir, pasaAGratis, type CadenaParaGratis } from './plan-gratis.ts';
import { hoyEnEstudio } from '../utils.ts';

// ─────────────────────────────────────────────────────────────────────────────
// El ÚNICO sitio que pasa un estudio a Founding Studio gratis (y lo cierra al
// acabar el margen). Lo llaman el gate (/api/billing/status) y los dos crons
// que, si no, mandarían avisos de prueba o de baja a quien ya es gratis.
//
// · Solo con el interruptor FOUNDING_GRATIS encendido para ese estudio.
// · Solo a quien no paga (`pasaAGratis`): ni un Checkout a medias, ni una
//   suscripción impagada que Stripe aún no ha cancelado. De una cadena, solo
//   su sede PRINCIPAL y solo si la cadena ya no paga (las demás sedes siguen
//   cerradas hasta que vuelva a pagar Cadena; decisión del 15-oct-2026).
// · Si tiene cliente en Stripe, se pregunta a Stripe ANTES: un webhook perdido
//   deja la fila en 'trialing' local mientras Stripe ya cobra (pasó el 18-21 de
//   agosto). Con una suscripción viva no se convierte: se avisa a Sentry. Si
//   Stripe no contesta, tampoco: mejor un día más sin el plan gratis que
//   dejar a alguien que paga con los límites del gratis. En una sede se
//   pregunta también por el cliente de la CADENA: un webhook perdido de la
//   cadena es el mismo caso.
// · Escritura compare-and-set contra lo que se leyó (estado, subscription_id):
//   si el webhook ha escrito algo en medio, no se pisa. NUNCA se toca
//   `subscription_evento_en`: un evento real anterior que llegase después se
//   descartaría como desordenado.
// · Al convertir tras un periodo PAGADO ('canceled') se borra la medición vieja:
//   una fecha de exceso de antes no puede dejarlo cerrado el primer día. Desde un
//   pago abandonado o una prueba, se conserva (`empiezaDeCeroAlConvertir`): si
//   no, un 'gratis_cerrado' se reabriría con 30 días más.
// ─────────────────────────────────────────────────────────────────────────────

export interface FilaParaGratis {
  id: string;
  subscription_status: string | null;
  subscription_id: string | null;
  cadena_id: string | null;
  stripe_customer_id: string | null;
  /** Pidió borrar sus datos: no se le resucita. */
  supresion_pedida_en?: string | null;
}

export const COLUMNAS_PARA_GRATIS = 'id, subscription_status, subscription_id, cadena_id, stripe_customer_id, supresion_pedida_en';

/** Lo que dice Stripe de un estudio que en la base no paga. */
export type RespuestaDeStripe =
  | 'no-paga' | 'sin-respuesta-de-stripe'
  /** Tiene una suscripción que da acceso (al día, en prueba o reintentando el cobro) y la base no lo sabe. */
  | 'paga-en-stripe'
  /** Tiene una sin cancelar que no le da acceso: impagada del todo, con el primer pago aún sin cobrar, o de otra sede. */
  | 'viva-sin-acceso'
  /** Stripe contesta que ese cliente no existe en la cuenta: preguntar otra vez no lo cambia. */
  | 'cliente-desconocido-en-stripe';

export type ResultadoConversion =
  | 'convertido' | 'no-toca' | 'cambio-en-medio' | Exclude<RespuestaDeStripe, 'no-paga'>
  /** Una sede cuya cadena no se pudo leer: ni se convierte ni se da por decidido. */
  | 'sin-leer-la-cadena';

/** La cadena de una sede, con lo que hace falta para decidir y preguntar a Stripe. */
export interface CadenaLeida extends CadenaParaGratis {
  stripeCustomerId: string | null;
}

/**
 * La cadena de la sede, si la sede es la PRINCIPAL (la más antigua de la
 * cadena: plan-gratis.ts explica por qué) y si otra sede ya está en el gratis.
 * `null` si el estudio no tiene cadena o la cadena no aparece; lanza si una
 * lectura falla.
 */
export async function leerCadenaParaGratis(admin: SupabaseClient, fila: Pick<FilaParaGratis, 'id' | 'cadena_id'>): Promise<CadenaLeida | null> {
  if (!fila.cadena_id) return null;
  const [cadena, primera, otraGratis] = await Promise.all([
    admin.from('cadenas').select('subscription_status, subscription_id, stripe_customer_id').eq('id', fila.cadena_id).maybeSingle(),
    admin.from('studios').select('id').eq('cadena_id', fila.cadena_id)
      .order('creado_en', { ascending: true, nullsFirst: false }).order('id', { ascending: true }).limit(1),
    admin.from('studios').select('id').eq('cadena_id', fila.cadena_id).neq('id', fila.id)
      .in('subscription_status', [ESTADO_GRATIS, ESTADO_GRATIS_CERRADO]).limit(1),
  ]);
  if (cadena.error) throw new Error(`leer cadena: ${cadena.error.message}`);
  if (primera.error) throw new Error(`leer sedes de la cadena: ${primera.error.message}`);
  if (otraGratis.error) throw new Error(`leer sedes gratis de la cadena: ${otraGratis.error.message}`);
  const c = cadena.data as { subscription_status: string | null; subscription_id: string | null; stripe_customer_id: string | null } | null;
  if (!c) return null;
  const principal = ((primera.data ?? []) as { id: string }[])[0]?.id ?? null;
  return {
    subscriptionStatus: c.subscription_status,
    subscriptionId: c.subscription_id,
    stripeCustomerId: c.stripe_customer_id,
    esPrincipal: principal === fila.id,
    otraSedeGratis: (otraGratis.data ?? []).length > 0,
  };
}

function stripePlataforma(esperaMs?: number): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || key.startsWith('sk_test_XXXX')) return null;
  return new Stripe(key, { apiVersion: '2026-06-24.dahlia', ...(esperaMs ? { timeout: esperaMs, maxNetworkRetries: 0 } : {}) });
}

/** Un mismo aviso de un estudio, una vez al día por servidor: con el panel cerrado, Manager repite la pregunta. */
const avisados = new Set<string>();
export function avisarUnaVezAlDia(mensaje: string, extra: Record<string, unknown> & { studioId: string }): void {
  const clave = `${hoyEnEstudio()}:${extra.studioId}:${mensaje}`;
  if (avisados.has(clave)) return;
  avisados.add(clave);
  // El aviso no puede tumbar la decisión.
  try { Sentry.captureMessage(mensaje, { level: 'warning', tags: { area: 'billing' }, extra }); } catch { /* sin Sentry, la decisión es la misma */ }
}

export interface OpcionesConversion {
  /** Para las pruebas; por defecto, el de la cuenta de plataforma. */
  stripe?: Pick<Stripe, 'subscriptions' | 'checkout' | 'invoices'> | null;
  /** Lo más que se espera a Stripe EN TOTAL, y a cada llamada, sin repetirla. Por defecto, lo del SDK. */
  esperaStripeMs?: number;
  entorno?: Record<string, string | undefined>;
}

/**
 * ¿Esa suscripción es de este estudio (o de su cadena)? Un cliente de Stripe puede pagar por varios: las sedes migradas en
 * la 0066 comparten el de su cadena. Como el webhook: manda la metadata y, en una antigua que no la lleva, el cliente; pero
 * lo que cuelga del cliente de una cadena solo vale para la sede si es del plan Cadena.
 */
function esSuya(s: SuscripcionPrevia, fila: FilaParaGratis, delClienteDeLaCadena: boolean): boolean {
  if (s.cadenaId) return s.cadenaId === fila.cadena_id;
  if (s.studioId) return s.studioId === fila.id;
  return !delClienteDeLaCadena || s.planCadena === true;
}

type LoQueDiceStripe = { respuesta: RespuestaDeStripe; estado?: string };

/**
 * Qué dice Stripe de un estudio que en la base no paga. No escribe nada: ni en la base ni en Stripe. Por eso se puede
 * cortar entera: son varias llamadas seguidas (dos clientes, primeras facturas), y con Stripe lento, que no caído,
 * cada una dentro de su límite sumaba el de todas a quien espera delante de la puerta.
 */
export async function preguntarAStripe(
  admin: SupabaseClient, fila: FilaParaGratis, cadena: Pick<CadenaLeida, 'stripeCustomerId'> | null, opciones: OpcionesConversion = {},
): Promise<LoQueDiceStripe> {
  const pregunta = leerEnStripe(admin, fila, cadena, opciones);
  if (!opciones.esperaStripeMs) return pregunta;
  let reloj: ReturnType<typeof setTimeout> | undefined;
  const tope = new Promise<LoQueDiceStripe>((corta) => {
    reloj = setTimeout(() => corta({ respuesta: 'sin-respuesta-de-stripe' }), opciones.esperaStripeMs);
  });
  try { return await Promise.race([pregunta, tope]); } finally { clearTimeout(reloj); }
}

/** Se mira su cliente y, en una sede, el de su cadena. */
async function leerEnStripe(
  admin: SupabaseClient, fila: FilaParaGratis, cadena: Pick<CadenaLeida, 'stripeCustomerId'> | null, opciones: OpcionesConversion,
): Promise<LoQueDiceStripe> {
  const clientes = [...new Set([fila.stripe_customer_id, cadena?.stripeCustomerId].filter((c): c is string => !!c))];
  if (clientes.length === 0) return { respuesta: 'no-paga' };
  const stripe = opciones.stripe !== undefined ? opciones.stripe : stripePlataforma(opciones.esperaStripeMs);
  if (!stripe) return { respuesta: 'sin-respuesta-de-stripe' };
  let viva: SuscripcionPrevia | undefined;
  let desconocido = false;
  for (const cliente of clientes) {
    let suscripciones: SuscripcionPrevia[];
    try {
      ({ suscripciones } = await leerPagosDelCliente(stripe, cliente));
    } catch (err) {
      if ((err as { code?: string } | null)?.code !== 'resource_missing') return { respuesta: 'sin-respuesta-de-stripe' };
      desconocido = true;
      continue;
    }
    // Manda la que da acceso: una impagada no tapa a otra al día, ni aquí ni en el cliente de la cadena. Con el primer
    // pago sin cobrar no da nada todavía, aunque figure activa (pago-pendiente.ts) o ya le haya salido otra factura.
    try {
      for (const s of suscripciones) {
        if (!accesoProducto({ subscriptionStatus: s.status }) || s.primerPagoEnCurso || !esSuya(s, fila, cliente === cadena?.stripeCustomerId)) continue;
        const alta = await conLaPrimeraFactura(admin, stripe, {
          id: s.id, status: s.status, latest_invoice: null, metadata: s.activarSinCobro ? { activarSinCobro: 'si' } : {},
        } as unknown as Stripe.Subscription);
        if (!primerPagoSinConfirmar(alta)) return { respuesta: 'paga-en-stripe', estado: s.status };
      }
    } catch {
      return { respuesta: 'sin-respuesta-de-stripe' };
    }
    viva ??= suscripciones.find(s => ESTADOS_VIVOS.includes(s.status));
  }
  if (viva) return { respuesta: 'viva-sin-acceso', estado: viva.status };
  return { respuesta: desconocido ? 'cliente-desconocido-en-stripe' : 'no-paga' };
}

/** Si toca, pasa el estudio a 'gratis' (plan BASE). Dice qué ha pasado. */
export async function convertirAGratisSiToca(admin: SupabaseClient, fila: FilaParaGratis, opciones: OpcionesConversion = {}): Promise<ResultadoConversion> {
  const entorno = opciones.entorno ?? process.env;
  if (!encendidaPara(entorno.FOUNDING_GRATIS, fila.id)) return 'no-toca';
  if (fila.supresion_pedida_en) return 'no-toca';
  const datos = { subscriptionStatus: fila.subscription_status, subscriptionId: fila.subscription_id, cadenaId: fila.cadena_id };
  // Lo barato primero: lo que no pasaría a gratis ni siendo la principal de una
  // cadena que no paga no lee nada más.
  if (!pasaAGratis({ ...datos, cadenaId: null })) return 'no-toca';
  let cadena: CadenaLeida | null = null;
  if (fila.cadena_id) {
    try {
      cadena = await leerCadenaParaGratis(admin, fila);
    } catch {
      return 'sin-leer-la-cadena';
    }
    if (!pasaAGratis({ ...datos, cadena })) return 'no-toca';
  }

  // El cliente del estudio y, en una sede, el de su cadena (las migradas en la
  // 0066 comparten uno): ninguno puede tener una suscripción viva.
  const { respuesta, estado } = await preguntarAStripe(admin, fila, cadena, opciones);
  if (respuesta === 'paga-en-stripe' || respuesta === 'viva-sin-acceso') {
    avisarUnaVezAlDia('[plan gratis] no se pasa a gratis: Stripe tiene una suscripción viva que la base no sabe',
      { studioId: fila.id, cadenaId: fila.cadena_id, estadoEnBd: fila.subscription_status, estadoCadenaEnBd: cadena?.subscriptionStatus ?? null, estadoEnStripe: estado });
  }
  if (respuesta !== 'no-paga') return respuesta;

  // Compare-and-set también contra la cadena leída: si la sede cambió de cadena
  // (o una suelta pasó a tener una) en medio, no se toca.
  let q = admin.from('studios').update({ subscription_status: ESTADO_GRATIS, plan: 'BASE' }).eq('id', fila.id);
  q = fila.cadena_id ? q.eq('cadena_id', fila.cadena_id) : q.is('cadena_id', null);
  q = fila.subscription_status === null ? q.is('subscription_status', null) : q.eq('subscription_status', fila.subscription_status);
  q = fila.subscription_id === null ? q.is('subscription_id', null) : q.eq('subscription_id', fila.subscription_id);
  const { data, error } = await q.select('id');
  if (error || !data?.length) return 'cambio-en-medio';

  // Tras un periodo pagado empieza de cero: ni la fecha de exceso ni las cifras
  // de antes valen. Si no, se conservan (`empiezaDeCeroAlConvertir`).
  if (empiezaDeCeroAlConvertir(fila.subscription_status)) await admin.from('uso_plan_gratis').delete().eq('studio_id', fila.id);
  return 'convertido';
}

/** Acabado el margen: 'gratis' → 'gratis_cerrado' (sin acceso para todo el servidor). Compare-and-set. */
export async function cerrarPlanGratis(admin: SupabaseClient, studioId: string): Promise<boolean> {
  const { data, error } = await admin.from('studios').update({ subscription_status: ESTADO_GRATIS_CERRADO })
    .eq('id', studioId).eq('subscription_status', ESTADO_GRATIS).select('id');
  return !error && !!data?.length;
}

/**
 * Deshace un exceso heredado que no tocaba: lo usa /interno al desvincular un
 * estudio de otra cuenta que NO era el mismo negocio (vinculos-gratis.ts). La
 * fecha heredada se escribió en TODOS los estudios gratis de la dueña, así que se
 * borra en todos (si no, la siguiente medición la volvería a juntar) y los que se
 * cerraron vuelven a 'gratis' (compare-and-set). La siguiente medición cuenta
 * solo lo suyo; si de verdad se pasa, empieza un margen nuevo. Devuelve los ids
 * reabiertos, o `null` si algo falla.
 */
export async function reabrirPlanGratis(admin: SupabaseClient, studioId: string): Promise<string[] | null> {
  const { data: fila, error: eFila } = await admin.from('studios').select('owner_auth_user_id').eq('id', studioId).maybeSingle();
  if (eFila || !fila) return null;
  const owner = (fila as { owner_auth_user_id: string | null }).owner_auth_user_id;
  let ids = [studioId];
  if (owner) {
    const { data, error } = await admin.from('studios').select('id')
      .eq('owner_auth_user_id', owner).in('subscription_status', [ESTADO_GRATIS, ESTADO_GRATIS_CERRADO]);
    if (error) return null;
    ids = [...new Set([studioId, ...((data ?? []) as { id: string }[]).map(s => s.id)])];
  }
  const { error: eUso } = await admin.from('uso_plan_gratis')
    .update({ excedido_desde: null, medido_en: null, intento_en: null }).in('studio_id', ids);
  if (eUso) return null;
  const { data: abiertos, error } = await admin.from('studios').update({ subscription_status: ESTADO_GRATIS })
    .in('id', ids).eq('subscription_status', ESTADO_GRATIS_CERRADO).select('id');
  if (error) return null;
  return ((abiertos ?? []) as { id: string }[]).map(a => a.id);
}
