import type { SupabaseClient } from '@supabase/supabase-js';
import Stripe from 'stripe';
import { idsDe } from '../billing/ids-compra.ts';

// Cupo EXACTO de las etapas «Cerrar la venta» (migr 20260921195853). La base
// decide y bloquea; esto solo envuelve las RPC y recupera plazas de cobros que
// Stripe confirma que ya no van a ocurrir.

export class EtapaAgotadaError extends Error {
  constructor() { super('ETAPA_AGOTADA'); this.name = 'EtapaAgotadaError'; }
}

export const MENSAJE_ETAPA_AGOTADA = 'Las plazas de esta oferta se han agotado.';

/**
 * «Máximo de altas activas» de una cuota (migr 20261217100000): se parece al cupo de una etapa, y las vías de compra lo
 * tratan igual (409 antes del cobro), pero es otro cupo y dice otra cosa.
 */
export class CupoAltasLlenoError extends EtapaAgotadaError {
  constructor() { super(); this.message = 'CUPO_ALTAS_LLENO'; this.name = 'CupoAltasLlenoError'; }
}

export const MENSAJE_CUPO_ALTAS_LLENO = 'Esta cuota está completa de momento.';

/** La clienta ya tiene (o está comprando) una cuota mensual: la base no aparta otra alta. */
export class CuotaYaActivaError extends Error {
  constructor() { super('CUOTA_YA_ACTIVA'); this.name = 'CuotaYaActivaError'; }
}
export const MENSAJE_CUOTA_YA_ACTIVA = 'Ya tienes una cuota mensual activa o en curso (comprada en la web o en el estudio). Para cambiarla, habla con el estudio: no te hemos cobrado nada.';
export function esCuotaYaActiva(e: unknown): boolean {
  if (e instanceof CuotaYaActivaError) return true;
  const msg = (e as { message?: unknown } | null)?.message;
  return typeof msg === 'string' && msg.includes('CUOTA_YA_ACTIVA');
}

export function esCupoAltasLleno(e: unknown): boolean {
  if (e instanceof CupoAltasLlenoError) return true;
  const msg = (e as { message?: unknown } | null)?.message;
  // CAPACIDAD_LLENA: la capacidad compartida del estudio (mensualidades, migr. 20261218130000) se agota igual que el tope.
  return typeof msg === 'string' && (msg.includes('CUPO_ALTAS_LLENO') || msg.includes('CAPACIDAD_LLENA'));
}

/** «Se agotó algo»: una plaza de etapa o el máximo de altas de la cuota. */
export function esEtapaAgotada(e: unknown): boolean {
  if (e instanceof EtapaAgotadaError || esCupoAltasLleno(e)) return true;
  const msg = (e as { message?: unknown } | null)?.message;
  return typeof msg === 'string' && msg.includes('ETAPA_AGOTADA');
}

/** La frase para quien intenta comprar, según qué se haya agotado. */
export function mensajeDeAgotado(e: unknown): string {
  return esCupoAltasLleno(e) ? MENSAJE_CUPO_ALTAS_LLENO : MENSAJE_ETAPA_AGOTADA;
}

/** Minutos que dura una reserva. Stripe exige ≥ 30 min para `expires_at` de una sesión. */
export const MINUTOS_RESERVA = 31;

export interface PlazaReservada { id: string; expiraEn: string; intento: number }

/**
 * Clave de idempotencia de Stripe para el cobro de esta plaza. Si el mismo
 * intento se liberó y se vuelve a reservar, la clave cambia: con la vieja,
 * Stripe devolvería la sesión caducada o el PaymentIntent cancelado.
 */
export const claveStripe = (clave: string, intento: number) => (intento > 0 ? `${clave}:r${intento}` : clave);

/**
 * Reserva una plaza antes de crear el cobro. null = el plan no tiene cupo
 * exacto ahora (se vende sin reserva). Lanza EtapaAgotadaError si no queda.
 * El mismo `clave` (el mismo intento) devuelve la misma plaza y su misma
 * caducidad: con idempotencia de Stripe, los parámetros del reintento tienen
 * que ser idénticos.
 */
export async function reservarPlazaEtapa(
  admin: SupabaseClient, planId: string, studioId: string, clave: string, ahora = new Date(),
  opciones: { socioId?: string | null } = {},
): Promise<PlazaReservada | null> {
  const expira = new Date(ahora.getTime() + MINUTOS_RESERVA * 60_000).toISOString();
  const etapa = await reservarPlazaDeEtapa(admin, planId, studioId, clave, expira);
  // Y el máximo de altas de la cuota, si lo tiene. Un cobro con las dos cosas lleva UN id: las llamadas por id de más
  // abajo (referencia, liberar) sirven para las dos plazas.
  let tarifa: PlazaReservada | null;
  try {
    tarifa = await reservarPlazaDeTarifa(admin, planId, studioId, clave, expira, etapa?.id, opciones.socioId ?? null);
  } catch (e) {
    // Sin plaza de cuota no hay compra: la de la etapa, si era de este intento y sin cobro, vuelve.
    if (etapa) await liberarPlazaSiEsDe(admin, etapa.id, null);
    throw e;
  }
  if (!etapa) return tarifa;
  if (!tarifa) return etapa;
  // La clave de Stripe cambia cuando CUALQUIERA de las dos se vuelve a reservar: la suma solo crece.
  return { id: etapa.id, expiraEn: etapa.expiraEn, intento: etapa.intento + tarifa.intento };
}

async function reservarPlazaDeTarifa(
  admin: SupabaseClient, planId: string, studioId: string, clave: string, expira: string, idEtapa?: string, socioId?: string | null,
): Promise<PlazaReservada | null> {
  // Con la clienta, una cuota mensual aparta su alta en la base ANTES de cobrar (migr. 20261220203152): la única
  // garantía de una sola cuota que respetan también la ficha, la Caja y reactivar.
  const { data, error } = await admin.rpc('tarifa_altas_reservar', {
    p_plan_id: planId, p_studio_id: studioId, p_clave: clave, p_expira_en: expira, ...(idEtapa ? { p_id: idEtapa } : {}),
    ...(socioId ? { p_socio_id: socioId } : {}),
  });
  if (error) {
    if (esCuotaYaActiva(error)) throw new CuotaYaActivaError();
    if (esCupoAltasLleno(error)) throw new CupoAltasLlenoError();
    throw error;
  }
  if (!data) return null;
  const { data: plaza, error: e2 } = await admin.from('tarifa_altas_plazas')
    .select('id, expira_en, intento').eq('id', data as string).single();
  if (e2) throw e2;
  return { id: plaza.id as string, expiraEn: (plaza.expira_en as string | null) ?? expira, intento: Number(plaza.intento ?? 0) };
}

async function reservarPlazaDeEtapa(
  admin: SupabaseClient, planId: string, studioId: string, clave: string, expira: string,
): Promise<PlazaReservada | null> {
  const { data, error } = await admin.rpc('reservar_plaza_etapa', {
    p_plan_id: planId, p_studio_id: studioId, p_clave: clave, p_expira_en: expira,
  });
  if (error) {
    if (esEtapaAgotada(error)) throw new EtapaAgotadaError();
    throw error;
  }
  if (!data) return null;
  const { data: plaza, error: e2 } = await admin.from('launch_stage_plazas')
    .select('id, expira_en, intento').eq('id', data as string).single();
  if (e2) throw e2;
  return { id: plaza.id as string, expiraEn: (plaza.expira_en as string | null) ?? expira, intento: Number(plaza.intento ?? 0) };
}

/** Guarda la referencia del cobro (cs_/pi_). false = no se pudo: hay que deshacer el cobro. */
export async function asignarRefPlaza(admin: SupabaseClient, plazaId: string, ref: string): Promise<boolean> {
  // La plaza es de la etapa, de la cuota o de las dos (mismo id): cada RPC solo actúa sobre la suya.
  const [etapa, tarifa] = await Promise.all([
    admin.rpc('asignar_ref_plaza_etapa', { p_plaza_id: plazaId, p_ref: ref }),
    admin.rpc('tarifa_altas_asignar_ref', { p_id: plazaId, p_ref: ref }),
  ]);
  if (etapa.error) console.error('[opening:cupo] asignar ref', etapa.error);
  if (tarifa.error) console.error('[opening:cupo] asignar ref (cuota)', tarifa.error);
  return (!etapa.error && etapa.data === true) || (!tarifa.error && tarifa.data === true);
}

export async function liberarPlaza(admin: SupabaseClient, plazaId: string): Promise<void> {
  const { error } = await admin.rpc('liberar_plaza_etapa', { p_plaza_id: plazaId });
  if (error) console.error('[opening:cupo] liberar', plazaId, error);
  const { error: e2 } = await admin.rpc('tarifa_altas_liberar', { p_id: plazaId });
  if (e2) console.error('[opening:cupo] liberar (cuota)', plazaId, e2);
}

/**
 * Suelta la plaza solo si es de ESTE cobro, o de ninguno (5-oct-2026). La plaza se
 * reserva con la clave del intento, así que dos peticiones del mismo intento pueden
 * tener la misma: soltarla porque el cobro de ESTA petición falló dejaba sin plaza
 * al cobro de la otra, todavía pagable (y se vendía una de más). Compare-and-set en
 * el propio UPDATE: si entre medias otro cobro la liga, no se toca.
 */
export async function liberarPlazaSiEsDe(admin: SupabaseClient, plazaId: string, ref: string | null): Promise<boolean> {
  const filtroRef = ref ? `stripe_ref.is.null,stripe_ref.eq.${ref}` : 'stripe_ref.is.null';
  if (ref && !/^(pi|cs)_[A-Za-z0-9_]+$/.test(ref)) return false;
  const { data, error } = await admin.from('launch_stage_plazas')
    .update({ estado: 'LIBERADA', updated_at: new Date().toISOString() })
    .eq('id', plazaId).eq('estado', 'RESERVADA').or(filtroRef)
    .select('id');
  if (error) { console.error('[opening:cupo] liberar si es de', plazaId, error); return false; }
  const { data: deCuota, error: e2 } = await admin.rpc('tarifa_altas_liberar_si_es_de', { p_id: plazaId, p_ref: ref });
  if (e2) console.error('[opening:cupo] liberar si es de (cuota)', plazaId, e2);
  return (data?.length ?? 0) > 0 || deCuota === true;
}

/** La plaza que no tiene ningún cobro ligado (un `idempotency_error`: ESTA petición no creó nada). */
export const liberarPlazaSinCobro = (admin: SupabaseClient, plazaId: string) => liberarPlazaSiEsDe(admin, plazaId, null);

/**
 * Las plazas que apartó un pago que se cierra sin haber llegado a tener cobro: sin referencia, nadie puede pagarlas, y si no
 * se sueltan esperan a caducar. `clave`: el principio de la del intento (puede llevar detrás el navegador que lo empezó).
 */
export async function liberarPlazasSinCobroDe(admin: SupabaseClient, studioId: string, clave: string): Promise<void> {
  const filas = await Promise.all((['launch_stage_plazas', 'tarifa_altas_plazas'] as const).map(tabla =>
    admin.from(tabla).select('id').eq('studio_id', studioId).eq('estado', 'RESERVADA').is('stripe_ref', null).like('clave', `${clave}%`)));
  for (const { error } of filas) if (error) console.error('[opening:cupo] buscar sin cobro', error);
  // La de la etapa y la de la cuota de un mismo cobro comparten id: se sueltan juntas.
  for (const id of new Set(filas.flatMap(({ data }) => (data ?? []).map(f => f.id as string)))) await liberarPlazaSinCobro(admin, id);
}

/** Tras `checkout.session.expired`/PaymentIntent cancelado. Solo suelta lo RESERVADO. */
export async function liberarPlazaPorRef(admin: SupabaseClient, ref: string): Promise<void> {
  const { error } = await admin.rpc('liberar_plaza_etapa_por_ref', { p_ref: ref });
  if (error) console.error('[opening:cupo] liberar por ref', ref, error);
  const { error: e2 } = await admin.rpc('tarifa_altas_liberar_por_ref', { p_ref: ref });
  if (e2) console.error('[opening:cupo] liberar por ref (cuota)', ref, e2);
}

/**
 * Al entregar un plan pagado, ANTES de insertar la suscripción. Nunca bloquea
 * la entrega: el dinero ya entró; si esto falla, el trigger de suscripciones
 * toma la plaza igual.
 */
export async function confirmarPlazaPorRef(admin: SupabaseClient, ref: string, suscripcionId: string): Promise<void> {
  try {
    const { error } = await admin.rpc('confirmar_plaza_etapa_por_ref', { p_ref: ref, p_suscripcion_id: suscripcionId });
    if (error) console.error('[opening:cupo] confirmar', ref, error);
    const { error: e2 } = await admin.rpc('tarifa_altas_confirmar_por_ref', { p_ref: ref, p_suscripcion_id: suscripcionId });
    if (e2) console.error('[opening:cupo] confirmar (cuota)', ref, e2);
  } catch (e) {
    console.error('[opening:cupo] confirmar', ref, e instanceof Error ? e.message : e);
  }
}

const PI_CANCELABLE = new Set(['requires_payment_method', 'requires_confirmation', 'requires_action']);

/**
 * Suelta la reserva SOLO si la fila sigue siendo el intento que se comprobó (misma referencia, mismo `intento`, todavía
 * RESERVADA y sin entregar), en un único UPDATE. Entre comprobar el pago en Stripe y soltar, otra limpieza puede haber
 * soltado esa misma fila y otro comprador reutilizarla (mismo id, `intento` + 1): soltar por id dejaría libre una
 * reserva nueva y viva, y se vendería una plaza de más.
 */
async function liberarSiSigueSiendoElIntento(
  admin: SupabaseClient, p: { id: string; stripe_ref: string | null; intento: number; deCuota: boolean },
): Promise<boolean> {
  if (p.deCuota) {
    const { data, error } = await admin.rpc('tarifa_altas_liberar_intento', { p_id: p.id, p_ref: p.stripe_ref, p_intento: p.intento });
    if (error) { console.error('[opening:cupo] liberar intento (cuota)', p.id, error); return false; }
    return data === true;
  }
  let q = admin.from('launch_stage_plazas')
    .update({ estado: 'LIBERADA', updated_at: new Date().toISOString() })
    .eq('id', p.id).eq('estado', 'RESERVADA').eq('intento', p.intento);
  q = p.stripe_ref ? q.eq('stripe_ref', p.stripe_ref) : q.is('stripe_ref', null);
  const { data, error } = await q.select('id');
  if (error) { console.error('[opening:cupo] liberar intento', p.id, error); return false; }
  return (data?.length ?? 0) > 0;
}

/**
 * Plazas RESERVADAS cuyo plazo pasó: se pregunta a Stripe y solo se sueltan si
 * el cobro ya no puede ocurrir (sesión caducada o expirada ahora, PaymentIntent
 * cancelado), o si ya se entregó por otra vía y el trigger le dio otra plaza.
 * Un pago en proceso (SEPA/Bizum) conserva la suya. Se llama antes de reservar
 * y en el barrido horario: una plaza abandonada vuelve a la venta sin cron nuevo.
 */
export async function recuperarPlazasCaducadas(
  admin: SupabaseClient, stripe: Stripe, planId: string, studioId: string, stripeAccount: string | null, ahora = new Date(),
): Promise<number> {
  const { data: etapas, error: e1 } = await admin.from('launch_stages')
    .select('id').eq('studio_id', studioId).eq('plan_id', planId).eq('al_completar', 'CERRAR');
  if (e1) return 0;
  // `intento` y `stripe_ref` son la foto del intento que se va a comprobar: la liberación final solo vale si la fila sigue siendo ESE intento.
  type Candidata = { id: string; stripe_ref: string | null; intento: number; deCuota: boolean };
  const plazas: Candidata[] = [];
  if (etapas?.length) {
    const { data, error: e2 } = await admin.from('launch_stage_plazas')
      .select('id, stripe_ref, intento').in('stage_id', etapas.map(e => e.id as string))
      .eq('estado', 'RESERVADA').lt('expira_en', ahora.toISOString()).limit(20);
    if (e2) return 0;
    for (const p of data ?? []) plazas.push({ id: p.id as string, stripe_ref: (p.stripe_ref as string | null) ?? null, intento: Number(p.intento ?? 0), deCuota: false });
  }
  // Las del «máximo de altas» de la cuota: mismas reglas. Las ya entregadas (con suscripción asignada) no se tocan.
  {
    const { data, error: e3 } = await admin.from('tarifa_altas_plazas')
      .select('id, stripe_ref, intento').eq('studio_id', studioId).eq('plan_id', planId)
      .eq('estado', 'RESERVADA').is('suscripcion_id', null).lt('expira_en', ahora.toISOString()).limit(20);
    if (e3) return 0;
    for (const p of data ?? []) plazas.push({ id: p.id as string, stripe_ref: (p.stripe_ref as string | null) ?? null, intento: Number(p.intento ?? 0), deCuota: true });
  }
  if (!plazas.length) return 0;

  // El cobro se entregó, pero su confirmación falló y el trigger tomó otra
  // plaza para la misma suscripción: esta se quedaría reservada para siempre.
  const entregadaPorOtraVia = async (ref: string, deCuota: boolean) => {
    if (deCuota) {
      // La suscripción existe (por la vía que sea): ella misma ocupa su plaza, esta reserva sobra.
      const { data } = await admin.from('suscripciones').select('id')
        .eq('id', idsDe(ref).suscripcionId).eq('studio_id', studioId).maybeSingle();
      return !!data;
    }
    const { data } = await admin.from('launch_stage_plazas').select('id')
      .eq('suscripcion_id', idsDe(ref).suscripcionId).eq('estado', 'VENDIDA').maybeSingle();
    return !!data;
  };

  let liberadas = 0;
  for (const p of plazas) {
    const ref = p.stripe_ref as string | null;
    try {
      let suelta = false;
      if (!ref) {
        // Reservada y el cobro nunca llegó a crearse (o no se pudo guardar su ref).
        suelta = true;
      } else if (ref.startsWith('cs_') && stripeAccount) {
        const s = await stripe.checkout.sessions.retrieve(ref, undefined, { stripeAccount });
        if (s.status === 'expired') suelta = true;
        else if (s.status === 'open') {
          await stripe.checkout.sessions.expire(ref, undefined, { stripeAccount, idempotencyKey: `plaza-expirar-${ref}` });
          suelta = true;
        } else if (s.status === 'complete') suelta = await entregadaPorOtraVia(ref, p.deCuota);
      } else if (ref.startsWith('pi_') && stripeAccount) {
        const pi = await stripe.paymentIntents.retrieve(ref, undefined, { stripeAccount });
        if (pi.status === 'canceled') suelta = true;
        else if (PI_CANCELABLE.has(pi.status)) {
          const c = await stripe.paymentIntents.cancel(ref, undefined, { stripeAccount, idempotencyKey: `plaza-cancelar-${ref}` });
          suelta = c.status === 'canceled';
        } else if (pi.status === 'succeeded') suelta = await entregadaPorOtraVia(ref, p.deCuota);
      } else if (ref.startsWith('pos:')) {
        // TPV: vuelve si la venta se anuló, nunca llegó a registrarse, o sigue
        // pendiente con un cobro que Stripe da por perdido. El cobro del TPV no
        // se cancela desde aquí: es del mostrador.
        const { data: venta } = await admin.from('ventas_pos')
          .select('estado, checkout_session_id, stripe_payment_intent_id')
          .eq('studio_id', studioId).eq('idempotencia_clave', claveDeRefPOS(ref)).maybeSingle();
        if (!venta || venta.estado === 'ANULADA') suelta = true;
        else if (venta.estado === 'PENDIENTE_PAGO' && stripeAccount) {
          if (venta.checkout_session_id) {
            const s = await stripe.checkout.sessions.retrieve(venta.checkout_session_id as string, undefined, { stripeAccount });
            suelta = s.status === 'expired';
          } else if (venta.stripe_payment_intent_id && !String(venta.stripe_payment_intent_id).startsWith('sumup:')) {
            // Un cobro del datáfono de SumUp (`sumup:`) no se le pregunta a Stripe:
            // la plaza vuelve cuando su venta se anule (lo cierra su sondeo o su aviso).
            const pi = await stripe.paymentIntents.retrieve(venta.stripe_payment_intent_id as string, undefined, { stripeAccount });
            suelta = pi.status === 'canceled';
          }
        }
      }
      if (suelta && await liberarSiSigueSiendoElIntento(admin, p)) liberadas++;
    } catch (e) {
      // Si Stripe no contesta, la plaza se queda reservada: mejor no vender
      // que vender una de más.
      console.error('[opening:cupo] recuperar plaza', p.id, e instanceof Error ? e.message : e);
    }
  }
  return liberadas;
}

/**
 * Compras online de cuota de ESTA clienta ya vencidas: se sueltan si Stripe confirma que
 * no pueden cobrarse (sesión caducada, PaymentIntent cancelable), antes de darle un alta
 * por otra vía (ficha, Caja, reactivar u otra compra). Un pago en curso conserva su
 * reserva (y sigue bloqueando: mejor no vender que cobrar dos cuotas). Nunca lanza.
 */
export async function recuperarReservasDeCuotaDeSocia(
  admin: SupabaseClient, studioId: string, socioId: string, ahora = new Date(),
): Promise<void> {
  try {
    const { data, error } = await admin.from('tarifa_altas_plazas').select('plan_id')
      .eq('studio_id', studioId).eq('socio_id', socioId).eq('estado', 'RESERVADA').is('suscripcion_id', null)
      .lt('expira_en', ahora.toISOString()).limit(20);
    if (error || !data?.length) return;
    await recuperarPlazasDelEstudio(admin, studioId, [...new Set(data.map(d => d.plan_id as string))], ahora);
  } catch (e) {
    console.error('[opening:cupo] recuperar reservas de cuota', e instanceof Error ? e.message : e);
  }
}

/**
 * Lo mismo para todos los planes con cupo de un estudio (o los indicados). La
 * usan el TPV antes de reservar y el barrido horario de apertura, que no tienen
 * un cliente de Stripe a mano. Sin Stripe configurado solo recupera lo que no
 * depende de él (sin ref, TPV anulado).
 */
export async function recuperarPlazasDelEstudio(
  admin: SupabaseClient, studioId: string, soloPlanes?: string[], ahora = new Date(),
): Promise<number> {
  const planes = await planesConPlazasARecuperar(admin, studioId, soloPlanes, ahora);
  if (planes.length === 0) return 0;

  const { data: studio } = await admin.from('studios').select('stripe_account_id').eq('id', studioId).maybeSingle();
  const key = process.env.STRIPE_SECRET_KEY;
  const conStripe = !!key && !key.startsWith('sk_test_XXXX');
  const stripe = new Stripe(conStripe ? key! : 'sk_test_sin_configurar', { apiVersion: '2026-06-24.dahlia' });
  const cuenta = conStripe ? ((studio?.stripe_account_id as string | null) ?? null) : null;

  let n = 0;
  for (const planId of planes) n += await recuperarPlazasCaducadas(admin, stripe, planId, studioId, cuenta, ahora);
  return n;
}

/**
 * Qué tarifas pueden tener plazas abandonadas que recuperar. Antes solo entraban las que tienen «máximo de altas»
 * (o etapa de lanzamiento): una tarifa con CAPACIDAD COMPARTIDA y sin tope propio reservaba plaza al abrir el cobro y,
 * si el checkout se abandonaba, esa plaza contaba como ocupada para TODAS las cuotas del calendario y nadie la soltaba.
 * Ahora entran también (1) las tarifas con capacidad compartida, (2) cualquier tarifa con una reserva vencida sin entregar
 * (por si el máximo se quitó después) y (3) si se pide un subconjunto y alguna de esas tarifas comparte capacidad, todas las
 * que la comparten: la plaza vencida de OTRA cuota ocupa la misma capacidad que quien quiere comprar ahora.
 */
async function planesConPlazasARecuperar(
  admin: SupabaseClient, studioId: string, soloPlanes: string[] | undefined, ahora: Date,
): Promise<string[]> {
  const { data: etapas } = await admin.from('launch_stages').select('plan_id')
    .eq('studio_id', studioId).eq('al_completar', 'CERRAR').not('limite_plazas', 'is', null);
  const { data: conMaximo } = await admin.from('planes_tarifa').select('id')
    .eq('studio_id', studioId).not('max_altas_activas', 'is', null);
  const { data: conCapacidad } = await admin.from('planes_tarifa').select('id')
    .eq('studio_id', studioId).eq('controla_capacidad', true);
  const { data: vencidas } = await admin.from('tarifa_altas_plazas').select('plan_id')
    .eq('studio_id', studioId).eq('estado', 'RESERVADA').is('suscripcion_id', null).lt('expira_en', ahora.toISOString()).limit(200);
  const compartidas = (conCapacidad ?? []).map(p => p.id as string);
  let planes = [...new Set([
    ...(etapas ?? []).map(e => e.plan_id as string),
    ...(conMaximo ?? []).map(p => p.id as string),
    ...compartidas,
    ...(vencidas ?? []).map(p => p.plan_id as string),
  ].filter(Boolean))];
  if (soloPlanes) {
    const pedidos = new Set(soloPlanes);
    const comparte = compartidas.some(id => pedidos.has(id));
    planes = planes.filter(p => pedidos.has(p) || (comparte && compartidas.includes(p)));
  }
  return planes;
}

/**
 * Para quien está a punto de comprar una cuota con capacidad compartida: además de las plazas vencidas de SU tarifa
 * (`recuperarPlazasCaducadas`), las de las demás cuotas que comparten el calendario. Mismas reglas: solo se suelta lo que
 * Stripe confirma que ya no puede cobrarse; un intento vigente (plazo sin vencer) ni se mira.
 */
export async function recuperarPlazasDeCapacidadCompartida(
  admin: SupabaseClient, stripe: Stripe, planId: string, studioId: string, stripeAccount: string | null, ahora = new Date(),
): Promise<number> {
  const { data: propio } = await admin.from('planes_tarifa').select('controla_capacidad')
    .eq('id', planId).eq('studio_id', studioId).maybeSingle();
  if (!propio?.controla_capacidad) return 0;
  const { data: otros } = await admin.from('planes_tarifa').select('id')
    .eq('studio_id', studioId).eq('controla_capacidad', true).neq('id', planId);
  let n = 0;
  for (const o of otros ?? []) n += await recuperarPlazasCaducadas(admin, stripe, o.id as string, studioId, stripeAccount, ahora);
  return n;
}

// ── TPV ────────────────────────────────────────────────────────────────────
// La venta se identifica por su clave de idempotencia (un reintento del TPV
// trae un id de venta nuevo, pero la base devuelve la venta original). Cada
// línea de plan con cupo reserva una plaza con ref `pos:<clave>:<plan>:<n>`.

export const refPlazaPOS = (clave: string, planId: string, n: number) => `pos:${clave}:${planId}:${n}`;

export function claveDeRefPOS(ref: string): string {
  const sinPrefijo = ref.slice('pos:'.length);
  const sinN = sinPrefijo.slice(0, sinPrefijo.lastIndexOf(':'));
  return sinN.slice(0, sinN.lastIndexOf(':'));
}

/**
 * Reserva una plaza por cada línea de plan antes de registrar la venta. Si
 * alguna etapa está llena, suelta las que ya reservó y lanza EtapaAgotadaError.
 * Devuelve los ids reservados (vacío si ningún plan tiene cupo).
 */
export async function reservarPlazasPOS(
  admin: SupabaseClient, studioId: string, clave: string, planIds: string[],
): Promise<string[]> {
  const reservadas: string[] = [];
  const vistos = new Map<string, number>();
  try {
    for (const planId of planIds) {
      const n = vistos.get(planId) ?? 0;
      vistos.set(planId, n + 1);
      const ref = refPlazaPOS(clave, planId, n);
      const plaza = await reservarPlazaEtapa(admin, planId, studioId, ref);
      if (!plaza) continue;
      reservadas.push(plaza.id);
      if (!(await asignarRefPlaza(admin, plaza.id, ref))) throw new Error('No se pudo ligar la plaza a la venta');
    }
    return reservadas;
  } catch (e) {
    for (const id of reservadas) await liberarPlaza(admin, id);
    throw e;
  }
}

/** Al entregar una línea de plan del TPV: pasa a VENDIDA una de sus plazas reservadas. */
export async function confirmarPlazaPOS(
  admin: SupabaseClient, clave: string, planId: string, suscripcionId: string,
): Promise<void> {
  // Nunca bloquea la entrega: la venta ya está cobrada (si falla, el trigger
  // de suscripciones toma plaza igual).
  try {
    const refs = Array.from({ length: 20 }, (_, n) => refPlazaPOS(clave, planId, n));
    const [etapa, cuota] = await Promise.all([
      admin.from('launch_stage_plazas').select('stripe_ref')
        .in('stripe_ref', refs).eq('estado', 'RESERVADA').order('stripe_ref').limit(1),
      admin.from('tarifa_altas_plazas').select('stripe_ref')
        .in('stripe_ref', refs).eq('estado', 'RESERVADA').is('suscripcion_id', null).order('stripe_ref').limit(1),
    ]);
    if (etapa.error || cuota.error) { console.error('[opening:cupo] plaza POS', etapa.error ?? cuota.error); return; }
    const primera = [etapa.data?.[0]?.stripe_ref, cuota.data?.[0]?.stripe_ref].filter(Boolean).sort()[0] as string | undefined;
    if (primera) await confirmarPlazaPorRef(admin, primera, suscripcionId);
  } catch (e) {
    console.error('[opening:cupo] plaza POS', e instanceof Error ? e.message : e);
  }
}

/**
 * Barrido horario del «máximo de altas» de las cuotas: las plazas abandonadas (cobro que ya no puede ocurrir) vuelven
 * aunque nadie intente comprar. Solo mira estudios con una reserva vencida, así que un estudio sin máximo no cuesta nada.
 */
export async function recuperarPlazasDeCuotas(admin: SupabaseClient, ahora = new Date()): Promise<number> {
  const { data, error } = await admin.from('tarifa_altas_plazas').select('studio_id')
    .eq('estado', 'RESERVADA').is('suscripcion_id', null).lt('expira_en', ahora.toISOString()).limit(200);
  if (error) throw error;
  let n = 0;
  for (const studioId of new Set((data ?? []).map(f => f.studio_id as string))) {
    n += await recuperarPlazasDelEstudio(admin, studioId);
  }
  return n;
}
