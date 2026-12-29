// ─────────────────────────────────────────────────────────────────────────────
// Una sola compra VIVA por persona y plan, sin clase (bono de la tienda, la
// lista de espera, el widget) — 19-dic-2026.
//
// ⚠️ EL FALLO QUE CIERRA: sin `sesionId` no hay fila de `pagos_clase`, y la
// clave de Stripe (`claveCheckoutEmbebido`) lleva el MINUTO. La misma socia
// desde el móvil y el portátil, o reabriendo la hoja en otro minuto, creaba
// DOS PaymentIntents pagables del mismo bono: dos cobros, dos entregas. El
// `pagoAnterior` de la ruta solo cubre la pantalla que tiene el client_secret.
//
// El dueño de «la compra abierta» es la fila de `compras_plan_abiertas` (migr
// 20261219163000), con el mismo esquema que `pagos_clase` (P06): la clave de
// Stripe es el id de la fila, y el cobro se ancla en ella. Esta parte decide,
// sin red, qué hacer con la fila viva. Lo que NO bloquea: una compra posterior
// legítima — en cuanto la anterior está ENTREGADA (su recibo existe), cancelada
// o devuelta, la fila se cierra y se abre otra.
//
// Puro y sin `@/`.
// ─────────────────────────────────────────────────────────────────────────────

import { MINUTOS_3DS_ABANDONADO } from './pago-anterior.ts';

/** Lo que identifica el CONTENIDO de la compra: si cambia algo, es otra compra. */
export interface ContenidoCompraPlan {
  planId: string;
  codigoDescuentoId: string | null;
  /** El precio tras el código (y el prorrateo), en céntimos, sin la matrícula. */
  importeCentimos: number;
  /** Las condiciones vigentes al crear el cobro: si el estudio las cambia, el cobro viejo no las lleva. */
  terminosHash: string | null;
}

/** La fila tal como se lee de `compras_plan_abiertas`. */
export interface FilaCompraPlan {
  id: string;
  estado: 'ABIERTA' | 'CERRADA' | string;
  plan_id: string;
  codigo_descuento_id: string | null;
  importe_centimos: number;
  terminos_hash: string | null;
  payment_intent_id: string | null;
  creado_en: string;
  actualizado_en?: string | null;
}

/** Cuánto se espera a otra petición que está creando el cobro de la misma fila. */
export const SEGUNDOS_PREPARANDOSE_COMPRA = 60;

/** En la metadata del cobro de un bono: la clase a cuya lista de espera iba a apuntarse con él. */
export const MARCA_LISTA_DE_ESPERA = 'esperaDeSesionId';

/** La clave de idempotencia de Stripe: el id de la fila (prefijo propio: nunca coincide con otra llamada). */
export function claveDeCompraPlan(filaId: string): string {
  return `checkout-embebido-plan-v1-${filaId}`;
}

export function mismaCompra(f: FilaCompraPlan, c: ContenidoCompraPlan): boolean {
  return f.plan_id === c.planId
    && (f.codigo_descuento_id ?? null) === (c.codigoDescuentoId ?? null)
    && Number(f.importe_centimos) === c.importeCentimos
    && (f.terminos_hash ?? null) === (c.terminosHash ?? null);
}

export type DecisionCompraPlan =
  /** No hay compra viva: se crea fila nueva. */
  | 'crear'
  /** La misma compra, con su cobro todavía pagable: se devuelve ESE (ni otro cobro ni otra matrícula). */
  | 'reutilizar'
  /** Otra petición está creando el cobro de esta fila ahora mismo. */
  | 'preparandose'
  /** Cobrada (o cobrándose) y todavía sin entregar: ni otro cobro ni el mismo otra vez. */
  | 'en-curso'
  /** Verificación del banco (3DS) a medias y reciente: no está pagado, pero tampoco se abre otro. */
  | 'a-medias'
  /** Hay que mirar el cobro en Stripe. */
  | 'mirar-stripe'
  /** Cobrada: hay que mirar si ya se entregó (su recibo) antes de decidir. */
  | 'mirar-entrega'
  /** La anterior ya terminó (entregada, cancelada, devuelta o sin cobro que valga): se cierra sin tocar Stripe y se abre otra. */
  | 'cerrar-y-crear'
  /** Otro contenido, o un 3DS abandonado: se cancela el cobro anterior y, si Stripe lo confirma, se abre otra. */
  | 'cancelar-y-crear'
  /** No se ha podido saber cómo está el cobro: no se crea otro. */
  | 'no-se-sabe';

const COBRANDOSE = new Set(['processing', 'requires_capture']);
const PAGABLE = new Set(['requires_payment_method', 'requires_confirmation']);

export interface LecturaCobro {
  /** `undefined` = todavía no se ha mirado; `null` = se intentó y no se pudo. */
  estado?: string | null;
  /** El cargo está devuelto entero. */
  reembolsado?: boolean;
  /** Solo con `succeeded`: `undefined` = sin mirar; `null` = no se pudo; `true` = su recibo existe. */
  entregado?: boolean | null;
}

/**
 * Qué hacer con la compra viva de esta persona y este plan. Un 3DS a medias se da por
 * abandonado contando desde la ÚLTIMA entrega del cobro (`actualizado_en`).
 */
export function decidirCompraPlan(
  fila: FilaCompraPlan | null,
  contenido: ContenidoCompraPlan,
  ahoraMs: number,
  cobro: LecturaCobro = {},
): DecisionCompraPlan {
  if (!fila || fila.estado !== 'ABIERTA') return 'crear';
  if (!fila.payment_intent_id) {
    // Sin cobro anclado: o lo está creando otra petición, o esa petición murió antes de
    // anclarlo (su client_secret no llegó a nadie: no hay nada pagable que proteger).
    const edadSeg = (ahoraMs - new Date(fila.creado_en).getTime()) / 1000;
    return edadSeg < SEGUNDOS_PREPARANDOSE_COMPRA ? 'preparandose' : 'cerrar-y-crear';
  }
  const { estado } = cobro;
  if (estado === undefined) return 'mirar-stripe';
  if (estado === null) return 'no-se-sabe';
  if (estado === 'canceled') return 'cerrar-y-crear';
  if (estado === 'succeeded') {
    if (cobro.reembolsado) return 'cerrar-y-crear';
    if (cobro.entregado === undefined) return 'mirar-entrega';
    if (cobro.entregado === null) return 'no-se-sabe';
    // Entregada: la siguiente compra del mismo plan es legítima (otro bono). Sin entregar,
    // el webhook está en camino: otro cobro sería el doble cobro que esto evita.
    return cobro.entregado ? 'cerrar-y-crear' : 'en-curso';
  }
  if (COBRANDOSE.has(estado)) return 'en-curso';
  if (estado === 'requires_action') {
    const desde = new Date(fila.actualizado_en ?? fila.creado_en).getTime();
    const abandonado = Number.isFinite(desde) && ahoraMs - desde >= MINUTOS_3DS_ABANDONADO * 60_000;
    return abandonado ? 'cancelar-y-crear' : 'a-medias';
  }
  if (PAGABLE.has(estado)) return mismaCompra(fila, contenido) ? 'reutilizar' : 'cancelar-y-crear';
  // Un estado de Stripe que no conocemos: no se arriesga otro cobro.
  return 'no-se-sabe';
}

export const MENSAJE_COMPRA_PREPARANDOSE = 'Estamos preparando tu pago. Un momento…';
export const MENSAJE_COMPRA_A_MEDIAS = 'Tienes un pago de este plan a medias (la verificación de tu banco). Termínalo, o espera unos minutos para empezar otro. En este intento no te hemos cobrado nada.';
export const MENSAJE_OTRO_BONO_A_MEDIAS = 'Tienes el pago de otro bono a medias (la verificación de tu banco). Termínalo, o espera unos minutos para empezar otro. En este intento no te hemos cobrado nada.';
export const MENSAJE_OTRO_BONO_EN_CURSO = 'Ya has pagado otro bono (o se está pagando) y todavía no se ha confirmado. Cuando lo veas en tu cuenta podrás apuntarte con él: no pagues otro. Si tarda, pregunta al estudio.';
export const MENSAJE_COMPRA_EN_CURSO = 'Ya has pagado este plan (o se está pagando). En cuanto se confirme lo verás en tu cuenta: no vuelvas a pagar.';
