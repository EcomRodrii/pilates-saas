// PAY-5 (auditoría 23-sep): doble suscripción al SaaS.
//
// El guard de «ya está activa» de /api/billing/checkout lee
// `studio.subscription_id`, que SOLO escribe el webhook. Entre el primer
// Checkout y la llegada de ese webhook pueden pasar minutos, y la clave de
// idempotencia de Stripe solo cubre el mismo minuto: dos intentos separados por
// más de 60 s eran dos Checkout Sessions reales y, pagadas las dos, dos
// suscripciones cobrando.
//
// La fuente de verdad no es nuestra BD sino Stripe. Antes de crear la sesión se
// le pregunta por lo que el customer ya tiene: una suscripción viva bloquea; un
// Checkout abierto del MISMO plan se reutiliza (la propietaria vuelve a la misma
// pantalla de pago en vez de abrir otra); uno abierto de OTRO plan se caduca,
// para que no queden dos formas de pagar a la vez.
//
// La decisión es pura y se prueba sola; `consultarCheckoutPrevio` solo hace las
// dos llamadas a Stripe.

import type Stripe from 'stripe';
import { planDePriceId } from './billing.ts';
import { primerPagoSinConfirmar } from './pago-pendiente.ts';

// Los estados en que una suscripción de STRIPE sigue viva: 'past_due' incluido
// (Stripe sigue reintentando el cobro), y 'unpaid' porque sigue siendo una
// suscripción que no se ha cancelado. Solo estados de Stripe: 'gratis'
// (Founding Studio gratis) da acceso pero no es una suscripción, y no va aquí.
export const ESTADOS_VIVOS = ['active', 'trialing', 'past_due', 'unpaid'];

export interface SuscripcionPrevia {
  id: string; status: string;
  /** La primera factura aún se está cobrando aunque figure viva (un adeudo). */
  primerPagoEnCurso?: true;
  /** Concedida a mano sin cobrar su primera factura (pago-pendiente.ts). */
  activarSinCobro?: true;
  /** De quién es, según su metadata: un cliente de Stripe puede pagar por varios estudios. Las antiguas no lo llevan. */
  studioId?: string; cadenaId?: string;
  /** Es del plan Cadena, por su precio. */
  planCadena?: true;
}
/**
 * La «clave» con la que se compara un Checkout abierto: el plan y, si es anual,
 * `:anual`. Un Checkout mensual abierto NO se reutiliza para quien ahora pide el
 * anual del mismo plan (cobraría otra cosa de lo que ha elegido): se caduca y se
 * abre el nuevo, como con un plan distinto. Sin `intervalo` en la metadata (los
 * Checkout de antes del pago anual) cuenta como mensual.
 */
export function claveDePlan(plan: string | null | undefined, intervalo?: string | null): string | null {
  if (!plan) return null;
  return intervalo === 'anual' ? `${plan}:anual` : plan;
}

export interface SesionAbiertaPrevia {
  id: string; url: string | null; plan: string | null;
  /** `client_secret` de un Checkout con el pago DENTRO de nuestra pantalla (esos no tienen `url`). */
  secreto?: string | null;
  /** Lleva un descuento aplicado: caducarlo se lo haría perder. */
  conDescuento?: boolean;
  /** El cupón que lleva, si lleva uno. */
  cupon?: string;
  /** La página deja teclear un nombre que sustituye al del cliente (`tax_id_collection`). */
  recogeNombre?: true;
}

/** `cupon`: el configurado, siga o no en plazo. `toca`: si este estudio lo tiene ahora. */
export interface OfertaEnCheckout { cupon: string | null; toca: boolean }

export type DecisionCheckoutPrevio =
  | { accion: 'bloquear'; motivo: 'suscripcion-viva' | 'pago-pendiente'; expirar: string[] }
  | { accion: 'reutilizar'; url?: string; secreto?: string; expirar: string[] }
  /** `cuponHeredado`: el descuento ya canjeado de una sesión que se caduca para proteger el nombre fiscal. */
  | { accion: 'crear'; expirar: string[]; cuponHeredado?: string };

/** Con el primer pago aún cobrable. */
export const aMedias = (s: SuscripcionPrevia) => s.status === 'incomplete' || s.primerPagoEnCurso === true;

export function decidirCheckoutPrevio(p: {
  plan: string;
  suscripciones: readonly SuscripcionPrevia[];
  sesionesAbiertas: readonly SesionAbiertaPrevia[];
  /** Esta petición acaba de canjear un descuento: una sesión vieja no lo lleva. */
  hayDescuentoNuevo: boolean;
  /** Quien pide quiere el pago dentro de la pantalla de reactivación, no la página de Stripe. */
  incrustado?: boolean;
  /**
   * La oferta de fin de año. Si le toca, solo sirve un Checkout abierto que ya lleve su cupón; si no le toca (acabó el
   * plazo o ya no es nuevo), solo uno que NO lo lleve. Cualquier otro cobraría otra cosa de lo que se ha enseñado.
   */
  oferta?: OfertaEnCheckout | null;
  /** El cliente ya tiene su nombre fiscal: una sesión que deje cambiarlo se caduca. */
  protegeNombre?: boolean;
}): DecisionCheckoutPrevio {
  // El primer pago aún se puede cobrar: no se abre otra contratación ni se caduca nada.
  if (p.suscripciones.some(aMedias)) {
    return { accion: 'bloquear', motivo: 'pago-pendiente', expirar: [] };
  }
  if (p.suscripciones.some(s => ESTADOS_VIVOS.includes(s.status))) {
    return { accion: 'bloquear', motivo: 'suscripcion-viva', expirar: [] };
  }
  const cuponDeOferta = p.oferta?.cupon;
  const delMismoPlan = p.sesionesAbiertas.filter(s => s.plan === p.plan
    && (!cuponDeOferta || (s.cupon === cuponDeOferta) === p.oferta?.toca)
    && !(p.protegeNombre && s.recogeNombre));
  // Sirve la que se puede abrir tal como se pide: con `url` (página de Stripe) o con
  // secreto (dentro de la pantalla). Quien pide lo segundo y tiene abierta la página
  // de Stripe CON descuento sigue en ella: caducarla le haría perder el descuento.
  const elegida = p.incrustado
    ? delMismoPlan.find(s => s.secreto) ?? delMismoPlan.find(s => s.url && s.conDescuento)
    : delMismoPlan.find(s => s.url);
  // Reutilizar solo si no se pierde el descuento recién canjeado y hay una sesión
  // que reutilizar; todo lo demás que siga abierto se caduca.
  if (!p.hayDescuentoNuevo && elegida) {
    const otras = p.sesionesAbiertas.filter(s => s.id !== elegida.id).map(s => s.id);
    return p.incrustado && elegida.secreto
      ? { accion: 'reutilizar', secreto: elegida.secreto, expirar: otras }
      : { accion: 'reutilizar', url: elegida.url as string, expirar: otras };
  }
  const cuponHeredado = p.protegeNombre
    ? p.sesionesAbiertas.find(s => s.recogeNombre && s.cupon && s.cupon !== cuponDeOferta)?.cupon
    : undefined;
  return { accion: 'crear', expirar: p.sesionesAbiertas.map(s => s.id), ...(cuponHeredado ? { cuponHeredado } : {}) };
}

const cuponDe = (s: Stripe.Checkout.Session): string | undefined => {
  const cupon = s.discounts?.[0]?.coupon;
  return (typeof cupon === 'string' ? cupon : cupon?.id) ?? undefined;
};

/**
 * Las páginas de pago abiertas que dejan cambiar el nombre fiscal y que se pueden
 * cerrar sin perder nada. Las que llevan un descuento ya aplicado NO: la
 * recompensa está canjeada y solo vive en esa sesión; la hereda el siguiente
 * intento con los datos completos.
 */
export function sesionesCerrablesSinPerder(sesiones: readonly SesionAbiertaPrevia[]): string[] {
  return sesiones.filter(s => s.recogeNombre && !s.conDescuento).map(s => s.id);
}

/** Lo que el cliente ya tiene en Stripe: sus suscripciones y sus Checkout de suscripción abiertos. */
export async function leerPagosDelCliente(
  stripe: Pick<Stripe, 'subscriptions' | 'checkout'>,
  customerId: string,
): Promise<{ suscripciones: SuscripcionPrevia[]; sesionesAbiertas: SesionAbiertaPrevia[] }> {
  const [subs, sesiones] = await Promise.all([
    stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 100, expand: ['data.latest_invoice'] }),
    stripe.checkout.sessions.list({ customer: customerId, status: 'open', limit: 20 }),
  ]);
  return {
    suscripciones: subs.data.map(s => ({
      id: s.id, status: s.status,
      ...(ESTADOS_VIVOS.includes(s.status) && primerPagoSinConfirmar(s) ? { primerPagoEnCurso: true as const } : {}),
      ...(s.metadata?.activarSinCobro === 'si' ? { activarSinCobro: true as const } : {}),
      ...(s.metadata?.studioId ? { studioId: s.metadata.studioId } : {}),
      ...(s.metadata?.cadenaId ? { cadenaId: s.metadata.cadenaId } : {}),
      ...(s.items?.data.some(i => planDePriceId(i.price?.id) === 'CADENA') ? { planCadena: true as const } : {}),
    })),
    sesionesAbiertas: sesiones.data
      .filter(s => s.mode === 'subscription')
      .map(s => ({
        id: s.id, url: s.url, plan: claveDePlan(s.metadata?.plan, s.metadata?.intervalo),
        // Solo se reutiliza el incrustado de solo tarjeta, que es el que se crea hoy: uno abierto con otros
        // métodos se caduca y se abre de nuevo.
        secreto: s.payment_method_types?.join() === 'card' ? s.client_secret ?? null : null,
        conDescuento: Boolean(s.discounts?.length),
        ...(cuponDe(s) ? { cupon: cuponDe(s) } : {}),
        ...(s.tax_id_collection?.enabled ? { recogeNombre: true as const } : {}),
      })),
  };
}

export async function consultarCheckoutPrevio(
  stripe: Pick<Stripe, 'subscriptions' | 'checkout'>,
  customerId: string,
  plan: string,
  hayDescuentoNuevo: boolean,
  incrustado = false,
  oferta: OfertaEnCheckout | null = null,
  protegeNombre = false,
): Promise<DecisionCheckoutPrevio> {
  return decidirCheckoutPrevio({ plan, ...(await leerPagosDelCliente(stripe, customerId)), hayDescuentoNuevo, incrustado, oferta, protegeNombre });
}
