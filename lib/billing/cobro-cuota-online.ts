// ─────────────────────────────────────────────────────────────────────────────
// El cobro del primer mes de una cuota comprada ONLINE (checkout hospedado y
// checkout embebido). El MISMO motor que el panel (`prorrateoDeAlta`), con las
// mismas reglas y los mismos importes, sin configuración aparte por canal: una
// alumna que compra desde la web tiene las condiciones de una dada de alta a mano
// (salvo el aplazamiento a «el día 1», que online no se puede: ver `prorrateo.ts`).
//
// El servidor RECALCULA siempre y es el único que decide el importe: el cobro
// (PaymentIntent o sesión) se crea con ESE importe y la pantalla enseña lo que el
// servidor devuelve (`total` y `cuotaFrase`) antes de que la alumna confirme el pago.
//
// Solo con el ajuste del estudio ACTIVO, en la compra de una cuota mensual de un
// mes SIN clase concreta (el «pagar y reservar» conserva su precio de siempre) y
// SIN recibo (pagar un recibo que ya se debe nunca se prorratea). Si la lectura del
// ajuste falla (p. ej. la migración aún no está aplicada) se cae a lo de siempre:
// jamás se bloquea una compra por esto.
// ─────────────────────────────────────────────────────────────────────────────

import type { SupabaseClient } from '@supabase/supabase-js';
import { hoyEnEstudio } from '../utils.ts';
import { ESTADOS_COBRABLES, esReciboCobrable } from './deuda-recibo.ts';
import { normalizarDiasMinimos, periodoDeCuotaAnterior, prorrateoDeAlta, type ProrrateoAlta } from './prorrateo.ts';
import { ventaCajaConPlanSinEntregar } from './primer-plan.ts';
import { escaparLike } from '../escapar-like.ts';

export type CobroCuotaOnline =
  | { tipo: 'normal' }
  | { tipo: 'prorrateo'; pr: ProrrateoAlta; importe: number }
  | { tipo: 'rechazo'; status: 400 | 409 | 503; codigo: string; error: string };
type Rechazo = Extract<CobroCuotaOnline, { tipo: 'rechazo' }>;

export interface EntradaCobroCuotaOnline {
  studioId: string;
  planId: string;
  plan: { tipo: string; precio: number; periodicidad_meses?: number | null };
  socioId: string | null;
  /** Sin ficha en sesión: el correo con el que paga. Es como la entrega la casará con su ficha. */
  email?: string | null;
  /** Ese correo es de quien compra: trae una sesión abierta con ÉL (código de 6 cifras, Google o Apple). */
  emailVerificado?: boolean;
  /** «Pagar y reservar» una clase concreta: no se prorratea. */
  conSesion: boolean;
  /** Pagar un recibo que ya se debe: no se prorratea. */
  conRecibo: boolean;
  hoyISO?: string;
  /** Venta anticipada: primer día de servicio futuro. Se prorratea desde él; lo que impide comprar se mira hoy. */
  inicioISO?: string | null;
}

/**
 * ¿Tiene una cuota mensual vencida y sin pagar? Con ella se paga ESA, no se compra otra (I-021): la de fecha pasada no
 * cuenta como vigente y se vendía de nuevo, con la anterior todavía debiéndose. La comparten el cobro y las opciones que
 * se ofrecen en la app. `null` = no se ha podido comprobar.
 *
 * `suyas` = sus suscripciones ACTIVA, PAUSADA y CANCELADA. Un recibo con disputa no cuenta. Una CANCELADA solo si la dio
 * de baja el cobro automático: FALLIDO y sin `tras_cancelar_cuota` (una baja pedida marca sus recibos vivos, y esa no
 * impide contratar de nuevo; pagarlo, en la automática, la reactiva).
 */
export async function tieneCuotaSinPagar(
  admin: SupabaseClient, studioId: string,
  suyas: ReadonlyArray<Record<string, unknown>>, hoy: string,
): Promise<boolean | null> {
  const vencidas = suyas.filter(s => !!s.fecha_fin && (s.fecha_fin as string) < hoy);
  if (vencidas.length === 0) return false;
  const { data: recibos, error: errDeudas } = await admin.from('recibos')
    .select('suscripcion_id, estado, importe, importe_devuelto, reembolso_stripe_id, reembolso_solicitado_en, disputa_estado, tras_cancelar_cuota')
    .eq('studio_id', studioId).in('suscripcion_id', vencidas.map(s => s.id as string)).in('estado', [...ESTADOS_COBRABLES]);
  if (errDeudas) return null;
  const conDeuda = new Set((recibos ?? []).filter(r => esReciboCobrable(r) && !r.disputa_estado
    && ((r.estado === 'FALLIDO' && !r.tras_cancelar_cuota) || vencidas.some(s => s.id === r.suscripcion_id && s.estado !== 'CANCELADA')))
    .map(r => r.suscripcion_id as string));
  const planIds = [...new Set(vencidas.filter(s => conDeuda.has(s.id as string)).map(s => s.plan_id as string))];
  if (planIds.length === 0) return false;
  const { data: tipos, error } = await admin.from('planes_tarifa').select('id, tipo').eq('studio_id', studioId).in('id', planIds);
  if (error) return null;
  return (tipos ?? []).some(t => planIds.includes(t.id as string) && t.tipo === 'MENSUAL');
}

/**
 * Lo que impide vender OTRA cuota mensual a una ficha: una viva (la misma u otra), una vencida sin pagar o una comprada
 * en la Caja sin entregar. `null` = se le puede vender.
 */
async function rechazoPorSusCuotas(
  admin: SupabaseClient, e: EntradaCobroCuotaOnline, socioId: string, hoy: string,
): Promise<Rechazo | null> {
  // Una cuota que ya tiene VIVA no se vuelve a comprar (19-dic-2026: se pagó dos veces, en la app y en la web).
  // Siempre, con o sin prorrateo y con o sin clase.
  // Y tampoco una segunda cuota mensual de OTRO plan (20-dic-2026): la misma regla que el panel y la
  // Caja (nunca dos cuotas mensuales; cambiarla es cosa del estudio, que da de baja la anterior).
  const { data: suyas, error } = await admin.from('suscripciones')
    .select('id, estado, fecha_fin, plan_id').eq('studio_id', e.studioId).eq('socio_id', socioId).in('estado', ['ACTIVA', 'PAUSADA', 'CANCELADA']);
  if (error) {
    return { tipo: 'rechazo', status: 503, codigo: 'error', error: 'No hemos podido comprobar tus cuotas. Inténtalo en un momento: en este intento no te hemos cobrado nada.' };
  }
  const vivas = (suyas ?? []).filter(s => s.estado !== 'CANCELADA');
  const vigentes = vivas.filter(s => (s.estado === 'ACTIVA' || s.estado === 'PAUSADA') && (!s.fecha_fin || (s.fecha_fin as string) >= hoy));
  if (vigentes.some(s => s.plan_id === e.planId)) {
    return { tipo: 'rechazo', status: 409, codigo: 'cuota-ya-activa', error: 'Ya tienes esta cuota activa: no hace falta que la pagues otra vez.' };
  }
  // Antes que «ya tienes otra»: si lo que tiene es la cuota vencida sin pagar, ese es el motivo que se le dice.
  const debe = await tieneCuotaSinPagar(admin, e.studioId, suyas ?? [], hoy);
  if (debe === null) {
    return { tipo: 'rechazo', status: 503, codigo: 'error', error: 'No hemos podido comprobar tus cuotas. Inténtalo en un momento: en este intento no te hemos cobrado nada.' };
  }
  if (debe) {
    return { tipo: 'rechazo', status: 409, codigo: 'cuota-sin-pagar', error: 'Tienes tu cuota sin pagar. Págala desde Pagos en tu app o habla con el estudio: en este intento no te hemos cobrado nada.' };
  }
  // La misma, pasada de fecha pero sin dar de baja (renovación en curso, sin recibo…): la base no admite una segunda
  // cuota activa mire la fecha que mire, así que la compra se cobraría sin entregarse.
  if (vivas.some(s => s.plan_id === e.planId)) {
    return { tipo: 'rechazo', status: 409, codigo: 'cuota-ya-activa', error: 'Ya tienes esta cuota dada de alta. Para renovarla, habla con el estudio: en este intento no te hemos cobrado nada.' };
  }
  // De OTRO plan cuenta cualquier activa o pausada (también una en renovación), como el panel y la Caja.
  const otros = [...new Set((vivas ?? []).filter(s => s.plan_id !== e.planId).map(s => s.plan_id as string | null).filter((x): x is string => Boolean(x)))];
  if (otros.length > 0) {
    const { data: tipos, error: errTipos } = await admin.from('planes_tarifa').select('id, tipo').eq('studio_id', e.studioId).in('id', otros);
    if (errTipos) {
      return { tipo: 'rechazo', status: 503, codigo: 'error', error: 'No hemos podido comprobar tus cuotas. Inténtalo en un momento: en este intento no te hemos cobrado nada.' };
    }
    if ((tipos ?? []).some(t => otros.includes(t.id as string) && t.tipo === 'MENSUAL')) {
      return { tipo: 'rechazo', status: 409, codigo: 'cuota-ya-activa', error: 'Ya tienes otra cuota mensual activa. Para cambiarla, habla con el estudio: en este intento no te hemos cobrado nada.' };
    }
  }
  // Una cuota comprada en el estudio (Caja) y aún sin entregar también cuenta.
  const enCaja = await ventaCajaConPlanSinEntregar(admin, e.studioId, socioId, { soloMensual: true });
  if (enCaja === null) {
    return { tipo: 'rechazo', status: 503, codigo: 'error', error: 'No hemos podido comprobar tus cuotas. Inténtalo en un momento: en este intento no te hemos cobrado nada.' };
  }
  if (enCaja) {
    return { tipo: 'rechazo', status: 409, codigo: 'cuota-ya-activa', error: 'Ya tienes una cuota comprada en el estudio pendiente de activar. Habla con el estudio: en este intento no te hemos cobrado nada.' };
  }
  return null;
}

/**
 * Sin ficha en sesión, la entrega casa el pago con la ficha de ese correo, y antes de cobrar hay que mirar sus cuotas.
 * Solo se mira con el correo CONFIRMADO: sin confirmar se contesta siempre lo mismo y no se consulta nada, así que
 * escribir un correo ajeno no cuenta (ni por el texto ni por el tiempo) si tiene ficha, cuota o deuda.
 * Devuelve la ficha de ese correo (`null` = no hay) o el rechazo.
 */
async function fichaDeInvitada(admin: SupabaseClient, e: EntradaCobroCuotaOnline): Promise<{ ficha: string | null } | Rechazo> {
  const correo = e.email?.trim();
  if (!correo || e.emailVerificado !== true) {
    return {
      tipo: 'rechazo', status: 409, codigo: 'confirma-correo',
      error: 'Para contratar una cuota, confirma tu correo: entra con él y te mandamos un código de 6 cifras. En este intento no te hemos cobrado nada.',
    };
  }
  const sinComprobar: Rechazo = { tipo: 'rechazo', status: 503, codigo: 'error', error: 'No hemos podido comprobar la compra. Inténtalo en un momento: en este intento no te hemos cobrado nada.' };
  // `*` es comodín de PostgREST y `escaparLike` no lo cubre.
  if (correo.includes('*')) return sinComprobar;
  const { data, error } = await admin.from('socios')
    .select('id').eq('studio_id', e.studioId).ilike('email', escaparLike(correo)).is('borrado_en', null).limit(1);
  if (error) return sinComprobar;
  return { ficha: (data?.[0] as { id?: string } | undefined)?.id ?? null };
}

export async function cobroCuotaOnline(admin: SupabaseClient, e: EntradaCobroCuotaOnline): Promise<CobroCuotaOnline> {
  if (e.conRecibo) return { tipo: 'normal' };
  const hoy = e.hoyISO ?? hoyEnEstudio();

  let ficha = e.socioId;
  if (e.plan.tipo === 'MENSUAL') {
    if (!ficha) {
      const invitada = await fichaDeInvitada(admin, e);
      if ('tipo' in invitada) return invitada;
      ficha = invitada.ficha;
    }
    const rechazo = ficha ? await rechazoPorSusCuotas(admin, e, ficha, hoy) : null;
    if (rechazo) return rechazo;
  }
  if (e.conSesion) return { tipo: 'normal' };

  const { data: ajuste, error: errAjuste } = await admin.from('studios')
    .select('cobro_proporcional_alta_activo, cobro_proporcional_dias_minimos').eq('id', e.studioId).maybeSingle();
  if (errAjuste || ajuste?.cobro_proporcional_alta_activo !== true) return { tipo: 'normal' };

  const pr = prorrateoDeAlta(
    { tipo: e.plan.tipo as 'MENSUAL', precio: Number(e.plan.precio), periodicidadMeses: e.plan.periodicidad_meses ?? undefined },
    e.inicioISO ?? hoy, normalizarDiasMinimos(ajuste.cobro_proporcional_dias_minimos), 'online',
  );
  if (!pr) return { tipo: 'normal' };

  // El mismo periodo no se cobra dos veces: una cuota CANCELADA suya cuyo ciclo llega a hoy y que se cobró
  // (o se debe) ya cubre estos días. La alumna lo arregla con el estudio, no pagando otra vez.
  // Solo con la ficha ya identificada (su sesión, o su correo confirmado) y para ESE mismo plan: mirar por un
  // correo sin confirmar revelaría a cualquiera si tiene cuota, y bloquear otro plan no evita ningún doble cobro.
  const socios = ficha ? [ficha] : [];
  if (socios.length > 0) {
    const { data: subs } = await admin.from('suscripciones')
      .select('id, socio_id, plan_id, estado, fecha_fin').eq('studio_id', e.studioId).in('socio_id', socios).eq('estado', 'CANCELADA').eq('plan_id', e.planId).gte('fecha_fin', hoy);
    const ids = (subs ?? []).map(s => s.id as string);
    if (ids.length > 0) {
      const [{ data: recs }, { data: planes }] = await Promise.all([
        admin.from('recibos').select('id, suscripcion_id, estado, fecha_vencimiento').eq('studio_id', e.studioId).in('suscripcion_id', ids),
        admin.from('planes_tarifa').select('id, tipo, periodicidad_meses').eq('studio_id', e.studioId)
          .in('id', [...new Set((subs ?? []).map(s => s.plan_id as string).filter(Boolean))]),
      ]);
      const previa = periodoDeCuotaAnterior({
        socioId: socios[0],
        suscripciones: (subs ?? []).map(s => ({
          id: s.id as string, socioId: s.socio_id as string | null, planId: s.plan_id as string | null, estado: s.estado as string, fechaFin: s.fecha_fin as string | null,
        })),
        recibos: (recs ?? []).map(r => ({ id: r.id as string, suscripcionId: r.suscripcion_id as string, estado: r.estado as string, fechaVencimiento: r.fecha_vencimiento as string | null })),
        planes: (planes ?? []).map(p => ({ id: p.id as string, tipo: p.tipo as string, periodicidadMeses: p.periodicidad_meses as number | null })),
        hoyISO: hoy,
      });
      if (previa) {
        return {
          tipo: 'rechazo', status: 409, codigo: 'periodo_ya_cobrado',
          error: 'Ya tienes una cuota de este mes pagada o pendiente de cobro. Habla con tu estudio para retomarla sin pagar dos veces.',
        };
      }
    }
  }

  return { tipo: 'prorrateo', pr, importe: pr.importe };
}
