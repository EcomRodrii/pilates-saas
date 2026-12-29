// ─────────────────────────────────────────────────────────────────────────────
// La intención de pagar UNA clase: una por persona, sea cual sea el canal (29-dic-2026).
//
// Quien paga una clase puede hacerlo con la tarjeta en la propia pantalla (`pi_…`) o en la página de Stripe, con Bizum
// (`cs_…`), con su sesión o sin cuenta. Es la misma compra: solo hay una plaza que darle. La fila de
// `intenciones_pago_clase` dice qué cobro tiene ahora ese derecho, y su turno hace que dos peticiones a la vez no puedan
// abrir uno cada una. Esta parte decide, sin red; la base de datos y Stripe, en `intencion-pago-clase-servidor.ts`.
//
// Saber el correo de alguien y la clase que quiere no demuestra que se sea esa persona. Un cobro que ya existe solo se
// cierra o se cuenta cómo va a quien demuestra que es SUYO; a los demás se les dice que hay uno empezado, siempre con el
// mismo texto. Y mientras no se sepa cómo ha quedado, no se abre otro para nadie.
//
// Volver a ENTREGARLO pide más: que lo empezara ella. Con su correo confirmado puede cerrar el que hay a su nombre, pero no
// seguir con él: pudo empezarlo cualquiera que escribiera ese correo, y ese alguien conserva cómo reconocerlo.
//
// Puro y sin `@/`.
// ─────────────────────────────────────────────────────────────────────────────

import { MINUTOS_3DS_ABANDONADO } from './pago-anterior.ts';

/** Lo que demuestra que un cobro ya abierto es de quien lo pide. Ni el correo escrito ni el de la ficha están, a propósito. */
export interface Titularidad {
  /** Su ficha, por su sesión o por un enlace firmado. */
  socioId: string | null;
  /** El de su sesión, confirmado. El que lleve la ficha no cuenta: puede ser una errata del estudio. */
  correo: string | null;
  /** El que ha demostrado, para esta clase, con el código que le llega. Se suma al de su sesión: puede pagar con otro. */
  correoConCodigo: string | null;
  /** El hash del valor al azar de este navegador, para esta clase. */
  intento: string | null;
  /** El id de la página de Stripe que tenía abierta: solo se le dio a ella. */
  pagina: string | null;
  /** El client_secret del cobro que tiene en pantalla: solo se le dio a ella. */
  secreto: string | null;
}

export const SIN_DEMOSTRAR: Titularidad = { socioId: null, correo: null, correoConCodigo: null, intento: null, pagina: null, secreto: null };

/** Un cobro de Stripe, con lo que dice de quién lo empezó y con qué correo. Las marcas las pone el servidor al crearlo. */
export interface CobroDeClase {
  id: string; client_secret?: string | null;
  metadata?: { socioId?: string; intento?: string; socioEmail?: string; esperaDeSesionId?: string } | null;
  /** El de la página de Stripe; el de un cobro con tarjeta va en `metadata.socioEmail`. */
  customer_email?: string | null;
}

/** Lo empezó ella: se le puede volver a entregar. */
export function loEmpezo(t: Titularidad, cobro: CobroDeClase): boolean {
  const md = cobro.metadata ?? {};
  return (!!t.socioId && md.socioId === t.socioId) || (!!t.intento && md.intento === t.intento)
    || (!!t.pagina && t.pagina === cobro.id) || (!!t.secreto && t.secreto === cobro.client_secret);
}

const correoLimpio = (c: string | null | undefined) => c?.trim().toLowerCase() || null;

/** Es suyo: se puede cerrar y decirle cómo va. El que se empezó con una ficha es de esa ficha, diga lo que diga el correo. */
export function esSuCobro(t: Titularidad, cobro: CobroDeClase): boolean {
  if (loEmpezo(t, cobro)) return true;
  const correo = correoLimpio(cobro.metadata?.socioEmail ?? cobro.customer_email);
  return !!correo && !cobro.metadata?.socioId && [t.correo, t.correoConCodigo].some(suyo => correoLimpio(suyo) === correo);
}

/** Cómo está el cobro que tiene la intención. */
export type EstadoDelCobro =
  /** Cancelado, caducado, devuelto entero, o entregado y ya sin plaza: no cuenta. */
  | 'libre'
  /** Nadie lo ha pagado y todavía se puede. */
  | 'pagable'
  /** En la verificación del banco desde hace poco. */
  | 'a-medias'
  /** Pagado, o pagándose. */
  | 'en-curso'
  /** Pagado, con una devolución que no se puede confirmar. */
  | 'devolucion-sin-confirmar'
  | 'no-se-sabe';

export type DecisionIntencion = 'seguir' | 'cerrar-y-seguir' | 'ajena' | 'en-curso' | 'a-medias' | 'devolucion-sin-confirmar' | 'no-se-sabe';

/**
 * `abandona`: ha vuelto atrás y deja el pago que tenía a medias en su banco. También si es suyo por el correo y no lo empezó
 * ella: esa verificación no la está esperando nadie que se sepa que es ella.
 */
export function decidirIntencion(estado: EstadoDelCobro, p: { suyo: boolean; abandona: boolean }): DecisionIntencion {
  if (estado === 'libre') return 'seguir';
  // Sin saber cómo está, para nadie. Va antes que «ajena»: no afirma que haya un pago.
  if (estado === 'no-se-sabe') return 'no-se-sabe';
  if (!p.suyo) return 'ajena';
  if (estado === 'pagable' || (estado === 'a-medias' && p.abandona)) return 'cerrar-y-seguir';
  return estado;
}

/** El estado de un cobro con tarjeta que NO está pagado. `entregadoEn`: la última vez que se le dio a quien paga. */
export function estadoDeTarjetaSinPagar(status: string, entregadoEn: string | null | undefined, ahoraMs: number): EstadoDelCobro {
  switch (status) {
    case 'canceled': return 'libre';
    case 'requires_payment_method':
    case 'requires_confirmation': return 'pagable';
    case 'requires_action': {
      const desde = new Date(entregadoEn ?? NaN).getTime();
      return Number.isFinite(desde) && ahoraMs - desde >= MINUTOS_3DS_ABANDONADO * 60_000 ? 'pagable' : 'a-medias';
    }
    case 'processing':
    case 'requires_capture': return 'en-curso';
    // Un estado de Stripe que no conocemos: no se arriesga otro cobro.
    default: return 'no-se-sabe';
  }
}

/** Lo que se espera a que un pago ya entregado (con su recibo) tenga su plaza, antes de dar por hecho que no la tuvo. */
export const MINUTOS_ENTREGA_CON_PLAZA = 15;

/**
 * Un cobro pagado y sin devolver: ¿sigue siendo el de esta clase? `plaza`: el estado de SU reserva. Sin entregar, siempre,
 * por mucho que tarde el aviso de Stripe. Entregado, mientras tenga su plaza; si la canceló o no la tuvo, puede volver a
 * comprar.
 */
export function estadoDeCobroPagado(p: { plaza: string | null; entregado: boolean; pagadoEnS: number | null }, ahoraMs: number): EstadoDelCobro {
  if (p.plaza) return p.plaza === 'CANCELADA' ? 'libre' : 'en-curso';
  if (!p.entregado) return 'en-curso';
  return p.pagadoEnS !== null && ahoraMs / 1000 - p.pagadoEnS >= MINUTOS_ENTREGA_CON_PLAZA * 60 ? 'libre' : 'en-curso';
}

/** Cuánto puede tardar una petición en abrir su cobro. Pasado, su turno caduca y ese cobro ya no se entrega. */
export const SEGUNDOS_DE_TURNO = 90;

export function turnoOcupado(fila: { turno?: string | null; turno_en?: string | null }, ahoraMs: number): boolean {
  if (!fila.turno) return false;
  const desde = new Date(fila.turno_en ?? NaN).getTime();
  return !(Number.isFinite(desde) && ahoraMs - desde >= SEGUNDOS_DE_TURNO * 1000);
}

export const CODIGO_PAGO_SIN_DEMOSTRAR = 'pago-empezado';
/** Vale igual esté a medias, pagándose o pagado: a quien no demuestra que es suyo no se le dice cómo va. */
export const MENSAJE_PAGO_SIN_DEMOSTRAR =
  'Ya hay un pago de esta clase empezado con ese correo, así que no hemos abierto otro. Si es tuyo, termínalo donde lo empezaste o entra con tu cuenta. Si no, inténtalo más tarde o escribe al estudio. En este intento no te hemos cobrado nada.';
