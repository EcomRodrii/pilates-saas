// Una sola forma de pagar a la vez la cuota de una persona (I-033). Dos pestañas eran dos sesiones de Stripe pagables
// y dos cargos, y la base solo admite entregar una. Antes de crear la sesión se mira que no haya una pagada y sin
// entregar (webhook que aún no ha llegado); después de crearla se caducan TODAS las demás de cuota de esa persona
// —cualquier plan mensual, cualquier código—, así que solo queda pagable la que se devuelve.
//
// Con `soloEstePlan` la misma regla protege un BONO: nunca dos cobros pagables del MISMO bono. Otro bono, u otro igual
// una vez entregado el anterior, sí se puede comprar: comprar dos a propósito es legítimo. Con `suelta`, lo mismo para una
// clase suelta comprada en la tienda.
//
// Con `clase`, además, todo lo que paga ESA clase es la misma compra, lleve el plan que lleve: una persona solo tiene una
// plaza por clase, así que el segundo cobro no le daría nada (`pagos_clase` ya lo impide entre tarjetas). Dos clases
// distintas son dos compras aunque el plan sea el mismo.
//
// Vale para los DOS canales: la web abre sesiones de Checkout y la app, PaymentIntents anotados en
// `compras_plan_abiertas` / `pagos_clase`. Cada canal, ya creado y anotado el suyo, cierra todo lo demás: así al
// menos uno de dos simultáneos ve al otro (en el peor caso se cierran los dos, nunca quedan dos pagables).
//
// Sin base de datos propia: las sesiones las da Stripe y los cobros de la app, esas dos tablas. La identidad es la
// ficha verificada por la sesión o el correo confirmado con su código — nunca un correo escrito sin más, que dejaría
// caducar el pago de otra persona. Con `correoEscrito` (quien paga UNA CLASE sin cuenta) solo se MIRA: si hay una página de
// esa clase abierta o pagada con ese correo que no empezó quien paga, no se abre otra (`ajena`), pero ni se cierra ni se
// dice cómo está. El turno entre peticiones y lo que demuestra que un pago es suyo son de `abrirIntencion`.

import type { SupabaseClient } from '@supabase/supabase-js';
import { idsDe } from './entregar-plan-comprado.ts';
import { quienPaga } from './clave-checkout-embebido.ts';
import { hoyEnEstudio } from '../utils.ts';
import { escaparLike } from '../escapar-like.ts';
import { esTablaQueFalta } from '../db/tabla-que-falta.ts';
import { sesionNoExisteEnStripe } from './pago-online-al-cobrar-a-mano.ts';
import { CODIGO_PAGO_EN_CURSO } from './pago-en-curso.ts';
import { MENSAJE_PAGO_DE_CLASE_EN_CURSO } from './pago-de-clase.ts';
import { MENSAJE_PAGO_SIN_COMPROBAR } from './pago-anterior.ts';
import { MENSAJE_COMPRA_EN_CURSO } from './compra-plan-abierta.ts';
import type { Devolucion } from './devolucion-del-pago.ts';

/** `ajena`: hay otro cobro de esa clase con ese correo y quien pregunta no ha demostrado que sea suyo. */
export type CobroPrevio = 'libre' | 'ya-pagada' | 'ajena' | 'no-se-sabe';

export interface SesionDeCuota {
  id: string;
  status?: string | null;
  payment_status?: string | null;
  created?: number;
  customer_email?: string | null;
  metadata?: Record<string, string> | null;
  amount_total?: number | null;
  /** Objeto solo si se pide expandido; con su cargo se sabe si ya se devolvió. */
  payment_intent?: string | { id?: string; latest_charge?: string | { refunded?: boolean } | null } | null;
}

export interface SesionesStripe {
  list(
    params: {
      status: 'open' | 'complete'; created: { gte: number }; limit: number;
      customer_details?: { email: string }; expand?: string[];
    },
    opciones: { stripeAccount: string },
  ): AsyncIterable<SesionDeCuota>;
  expire(id: string, params: undefined, opciones: { stripeAccount: string }): PromiseLike<unknown>;
  retrieve(id: string, params: undefined, opciones: { stripeAccount: string }): PromiseLike<SesionDeCuota>;
}

/** Los cobros de cuota de la app (PaymentIntents). Sus cierres los ponen sus dueños: cancelan y devuelven lo retenido. */
export interface CobrosDeApp {
  leer(paymentIntentId: string): Promise<{ status: string; reembolsado: boolean; importeCentimos?: number | null; creado?: number }>;
  /** `compra` = fila de `compras_plan_abiertas`; `clase` = de `pagos_clase`. */
  cerrar(canal: 'compra' | 'clase', filaId: string, paymentIntentId: string): Promise<'cerrado' | 'pagado' | 'no-se-sabe'>;
}

/** El pago ya hecho y sin entregar que ha cortado la venta. `cobrado: false` = aún se está procesando. */
export interface CobroPagado {
  canal: 'web' | 'compra' | 'clase';
  /** `cs_…` o `pi_…`. */
  referencia: string;
  sesionClaseId: string | null;
  creadoS: number | null;
  cobrado: boolean;
  /** Cobrado hace más de un día: ya no lo entrega nadie solo. */
  atascado?: boolean;
  importeCentimos?: number | null;
}

export const MENSAJE_BONO_PAGADO_SIN_ENTREGAR =
  'Ya has pagado este bono y lo estamos terminando de entregar. No vuelvas a pagarlo: podrás usarlo en cuanto aparezca en tus bonos. Si no aparece, escribe al estudio.';
export const MENSAJE_BONO_ATASCADO =
  'Ya has pagado este bono y todavía no se te ha entregado. No vuelvas a pagarlo: escribe al estudio para que te lo active o te devuelva el dinero.';

/**
 * ¿Este bono exige que quien no tiene ficha confirme su correo? Sin cuenta se sigue pagando la clase suelta (PUNTUAL, o
 * un bono de una sesión que paga esa clase) y la de prueba.
 */
export function bonoExigeCorreo(
  plan: { tipo: string; sesiones?: number | null; es_prueba?: boolean | null }, sesionClaseId: unknown,
): boolean {
  return plan.tipo === 'BONO' && plan.es_prueba !== true && !(sesionClaseId && plan.sesiones === 1);
}
export const BONO_SIN_CORREO = {
  error: 'Para comprar un bono, confirma tu correo: entra con él y te mandamos un código de 6 cifras. En este intento no te hemos cobrado nada.',
  codigo: 'confirma-correo',
};

/**
 * Qué se le contesta a quien va a pagar un bono que ya pagó y aún no tiene; `null` = puede seguir. Si el pago es el de
 * la app para ESTA clase, se devuelve su `pi` y la pantalla pasa a confirmar la plaza. Nunca otro cobro ni «agotado».
 */
export function respuestaBonoYaPagado(
  previo: CobroPrevio, pagado: CobroPagado | null, sesionClaseId: string | null,
  /** La app comprando SIN clase: ahí su propia compra ya se contestaba como `pago-en-curso`, y así sigue. */
  compraSinClase = false,
): {
  status: 409 | 503; cuerpo: { error: string; codigo?: string; pi?: string; sinReintento?: true };
} | null {
  if (previo === 'libre') return null;
  if (previo === 'no-se-sabe') return { status: 503, cuerpo: { error: MENSAJE_PAGO_SIN_COMPROBAR, codigo: 'error' } };
  if (pagado?.canal === 'clase' && sesionClaseId && pagado.sesionClaseId === sesionClaseId) {
    return { status: 409, cuerpo: { error: MENSAJE_PAGO_DE_CLASE_EN_CURSO, codigo: CODIGO_PAGO_EN_CURSO, pi: pagado.referencia, sinReintento: true } };
  }
  if (compraSinClase && pagado?.canal === 'compra') {
    return { status: 409, cuerpo: { error: MENSAJE_COMPRA_EN_CURSO, codigo: CODIGO_PAGO_EN_CURSO, sinReintento: true } };
  }
  const error = pagado?.atascado ? MENSAJE_BONO_ATASCADO : MENSAJE_BONO_PAGADO_SIN_ENTREGAR;
  return { status: 409, cuerpo: { error, codigo: 'ya-pagado', sinReintento: true } };
}

// Una sesión de Checkout vive como mucho 24 h.
const VIDA_SESION_S = 25 * 3600;
// Stripe las da de la más nueva a la más vieja: pasado el techo quedan sin mirar las antiguas, nunca las pestañas
// recientes. No se corta la venta por volumen: un estudio con muchos pagos se quedaría sin vender cuotas.
export const TECHO_SESIONES_DE_CUOTA = 1000;
// Hasta cuándo un bono cobrado en la web y sin entregar impide volver a comprarlo.
export const DIAS_BONO_SIN_ENTREGAR = 90;

/** ¿Un cobro con este plan y esta clase paga lo mismo que el que se va a abrir? `cuota`: el otro es de una cuota. */
type MismaCompra = (planId: string | null | undefined, claseId: string | null | undefined, cuota: boolean) => boolean;

/**
 * `null` = no se ha podido leer. `conCuotas`: para decidir hace falta saber cuáles son de cuota.
 * `email` (confirmado): además, lo que pagó con él sin ficha, que se guarda sin `socio_id`.
 */
async function cobrosDeAppDe(
  admin: SupabaseClient, studioId: string, socioId: string | null, email: string | null, mismaCompra: MismaCompra, conCuotas: boolean,
) {
  const nada = { data: [], error: null };
  const clasesDe = (columna: 'socio_id' | 'pagador', valor: string) => admin.from('pagos_clase')
    .select('id, plan_id, sesion_id, payment_intent_id, referencia_stripe')
    .eq('studio_id', studioId).eq(columna, valor).in('estado', ['ABIERTO', 'PAGADO']);
  const [compras, clases, sinFicha] = await Promise.all([
    socioId
      ? admin.from('compras_plan_abiertas').select('id, plan_id, payment_intent_id')
        .eq('studio_id', studioId).eq('socio_id', socioId).eq('estado', 'ABIERTA')
      : nada,
    socioId ? clasesDe('socio_id', socioId) : nada,
    email ? clasesDe('pagador', quienPaga(null, email)) : nada,
  ]);
  if ([compras, clases, sinFicha].some((r) => r.error && !esTablaQueFalta(r.error))) return null;
  type Fila = { id: string; plan_id: string; sesion_id?: string | null; payment_intent_id: string | null; referencia_stripe?: string | null };
  const filas = [
    ...((compras.data ?? []) as Fila[]).map((f) => ({ ...f, canal: 'compra' as const })),
    // Las de Checkout hospedado son sesiones: ya salen en la lista de Stripe.
    ...([...(clases.data ?? []), ...(sinFicha.data ?? [])] as Fila[])
      .filter((f) => !f.referencia_stripe?.startsWith('cs_')).map((f) => ({ ...f, canal: 'clase' as const })),
  ].flatMap((f) => (f.payment_intent_id ? [{ ...f, payment_intent_id: f.payment_intent_id }] : []));
  if (filas.length === 0) return [];
  if (!conCuotas) return filas.filter((f) => mismaCompra(f.plan_id, f.sesion_id, false));
  const { data, error } = await admin.from('planes_tarifa').select('id')
    .eq('studio_id', studioId).eq('tipo', 'MENSUAL').in('id', [...new Set(filas.map((f) => f.plan_id))]);
  if (error) return null;
  const cuotas = new Set((data ?? []).map((p) => p.id as string));
  return filas.filter((f) => mismaCompra(f.plan_id, f.sesion_id, cuotas.has(f.plan_id)));
}

export async function cerrarCobrosAnterioresDeCuota(
  sesiones: SesionesStripe,
  admin: SupabaseClient,
  p: {
    cuenta: string; studioId: string; planId: string; socioId: string | null; emailVerificado: string | null;
    app: CobrosDeApp;
    /** El que se va a devolver a quien paga (`cs_…` o `pi_…`); `null` antes de crearlo (entonces no se cierra nada). */
    cobroActual: string | null;
    ahoraMs?: number;
    /** Bono: «el mismo cobro» es solo el de `planId`, no el de cualquier cuota. */
    soloEstePlan?: boolean;
    /** Clase suelta: sin clase, «el mismo cobro» es el de `planId` también sin clase; con clase, solo lo que pague `clase`. */
    suelta?: boolean;
    /** La clase que paga (o para cuya lista de espera es): cualquier otro cobro de ESA clase es la misma compra. */
    clase?: string | null;
    /** Sin ficha ni correo confirmado, y solo con `clase`: el correo con el que se paga. Mira si hay otra página; no cierra las que no empezó. */
    correoEscrito?: string | null;
    /** Con `correoEscrito`: las que sí son de quien paga (`esSuCobro`). Esas se cierran o se dicen como las de quien se identifica. */
    laEmpezo?: (s: SesionDeCuota) => boolean;
    /** ¿Se devolvió entero? Una compra sin entregar y ya devuelta no corta la siguiente. */
    devolucion?: (s: SesionDeCuota) => Promise<Devolucion>;
    /** Recibe el pago que hace contestar `ya-pagada`. */
    alEncontrarPagado?: (pagado: CobroPagado) => void;
  },
): Promise<CobroPrevio> {
  const correoEscrito = !p.socioId && !p.emailVerificado && p.clase ? p.correoEscrito?.trim().toLowerCase() || null : null;
  if (!p.socioId && !p.emailVerificado && !correoEscrito) return 'libre';
  const opciones = { stripeAccount: p.cuenta };
  const ahoraS = Math.floor((p.ahoraMs ?? Date.now()) / 1000);
  const created = { gte: ahoraS - VIDA_SESION_S };
  const email = p.emailVerificado?.toLowerCase() ?? null;
  let ficha = p.socioId;
  const mismaCompra: MismaCompra = (planId, claseId, cuota) => {
    if (p.clase && claseId === p.clase) return true;
    if (p.suelta || correoEscrito) return !p.clase && !claseId && planId === p.planId;
    // `planId`: las sesiones abiertas antes de marcar las cuotas con `cuota`.
    return planId === p.planId || (!p.soloEstePlan && cuota);
  };
  const esSuya = (s: SesionDeCuota) => {
    const m = s.metadata ?? {};
    if (s.id === p.cobroActual || m.studioId !== p.studioId || m.reciboId || !mismaCompra(m.planId, m.sesionId, m.cuota === '1')) return false;
    // Solo para no abrir otra: vale cualquiera de esa clase con ese correo, la abriera con su cuenta o sin ella.
    if (correoEscrito) return s.customer_email?.toLowerCase() === correoEscrito;
    // Con ficha en la sesión manda la ficha; sin ella (la abrió sin entrar), su correo.
    if (m.socioId) return m.socioId === ficha;
    return !!email && s.customer_email?.toLowerCase() === email;
  };
  const suyas = async (status: 'open' | 'complete') => {
    const out: SesionDeCuota[] = [];
    let vistas = 0;
    for await (const s of sesiones.list({ status, created, limit: 100 }, opciones)) {
      if (esSuya(s)) out.push(s);
      if (++vistas >= TECHO_SESIONES_DE_CUOTA) {
        console.warn('[cuota-un-solo-cobro] techo de sesiones alcanzado', p.cuenta, status);
        break;
      }
    }
    return out;
  };

  try {
    if (!ficha && email) {
      // `*` es comodín de PostgREST y `escaparLike` no lo cubre.
      if (email.includes('*')) return 'no-se-sabe';
      const { data, error } = await admin.from('socios')
        .select('id').eq('studio_id', p.studioId).ilike('email', escaparLike(email)).is('borrado_en', null).limit(1);
      if (error) return 'no-se-sabe';
      ficha = (data?.[0] as { id?: string } | undefined)?.id ?? null;
    }

    // Primero las abiertas: la que se pague entre medias sale después en la lista de completadas.
    const abiertas = correoEscrito || p.cobroActual ? await suyas('open') : [];
    if (correoEscrito && abiertas.some((s) => !p.laEmpezo?.(s))) return 'ajena';
    if (p.cobroActual) {
      for (const s of abiertas) {
        try {
          await sesiones.expire(s.id, undefined, opciones);
        } catch (e) {
          // Otra petición suya puede haberla caducado ya. Cualquier otra cosa: podría seguir pagable.
          if ((await sesiones.retrieve(s.id, undefined, opciones)).status !== 'expired') throw e;
        }
      }
    }

    for (const s of (await suyas('complete')).filter((x) => x.payment_status === 'paid')) {
      // Con recibo ya se entregó (o quedó apuntada para revisar): decide la regla de sus cuotas, no esta.
      const { data, error } = await admin.from('recibos').select('id')
        .eq('id', idsDe(s.id).reciboId).eq('studio_id', p.studioId).maybeSingle();
      if (error) return 'no-se-sabe';
      if (!data) {
        const devuelto = await p.devolucion?.(s);
        if (devuelto === 'devuelto') continue;
        if (correoEscrito && !p.laEmpezo?.(s)) return 'ajena';
        if (devuelto === 'no-se-sabe') return 'no-se-sabe';
        p.alEncontrarPagado?.({ canal: 'web', referencia: s.id, sesionClaseId: s.metadata?.sesionId ?? null, creadoS: s.created ?? null, cobrado: true });
        return 'ya-pagada';
      }
    }

    // Bono: el cobro web de hace más de un día ya no está en la lista de arriba y nadie lo va a entregar solo. Se
    // busca solo en los pagos de sus correos. Lo suelta el estudio: devolviendo el dinero o dándole ese bono.
    if (p.soloEstePlan && !p.cobroActual) {
      const correos = new Set(email ? [email] : []);
      if (ficha) {
        const { data, error } = await admin.from('socios').select('email').eq('id', ficha).eq('studio_id', p.studioId).maybeSingle();
        if (error) return 'no-se-sabe';
        const suyo = (data as { email?: string | null } | null)?.email?.trim().toLowerCase();
        if (suyo) correos.add(suyo);
      }
      for (const correo of correos) {
        let vistas = 0;
        try {
          for await (const s of sesiones.list({
            status: 'complete', created: { gte: ahoraS - DIAS_BONO_SIN_ENTREGAR * 86_400 }, limit: 100,
            customer_details: { email: correo }, expand: ['data.payment_intent.latest_charge'],
          }, opciones)) {
            if (++vistas > TECHO_SESIONES_DE_CUOTA) break;
            if (s.payment_status !== 'paid' || !s.created || s.created >= created.gte || !esSuya(s)) continue;
            const pi = typeof s.payment_intent === 'object' ? s.payment_intent : null;
            const { data: recibo, error } = await admin.from('recibos').select('id')
              .eq('id', idsDe(s.id).reciboId).eq('studio_id', p.studioId).maybeSingle();
            if (error) return 'no-se-sabe';
            if (recibo) continue;
            if (ficha) {
              const { data: dado, error: errDado } = await admin.from('suscripciones').select('id')
                .eq('studio_id', p.studioId).eq('socio_id', ficha).eq('plan_id', p.planId)
                .gte('fecha_inicio', hoyEnEstudio(new Date(s.created * 1000)));
              if (errDado) return 'no-se-sabe';
              // La entrega de OTRA compra online (`sus-web-…`) es de su propio pago: no salda este.
              const propia = idsDe(s.id).suscripcionId;
              if (dado?.some((d) => d.id === propia || !String(d.id).startsWith('sus-web-'))) continue;
            }
            // Solo si sigue sin entregar. El cargo figura devuelto aunque el reembolso no haya terminado: lo suelta uno completado.
            if (typeof pi?.latest_charge === 'object' && pi.latest_charge?.refunded === true) {
              const devuelto = p.devolucion ? await p.devolucion(s) : 'devuelto';
              if (devuelto === 'devuelto') continue;
              if (devuelto === 'no-se-sabe') return 'no-se-sabe';
            }
            p.alEncontrarPagado?.({
              canal: 'web', referencia: s.id, sesionClaseId: s.metadata?.sesionId ?? null, creadoS: s.created,
              cobrado: true, atascado: true, importeCentimos: s.amount_total ?? null,
            });
            return 'ya-pagada';
          }
        } catch (e) {
          // El correo de la ficha llega sin validar. Si Stripe no lo admite como correo, se pasa al siguiente: tumbar
          // la comprobación dejaría sin poder comprar a quien ha entrado con uno bueno. Cualquier otro fallo, no.
          const { code, param } = e as { code?: string; param?: string };
          if (code !== 'email_invalid' || param !== 'customer_details[email]') throw e;
        }
      }
    }
    // Los de tarjeta (`pagos_clase`) los mira cada ruta con `cerrarPagoDeClaseVivo`, que exige lo mismo.
    if (correoEscrito) return 'libre';
    const deApp = await cobrosDeAppDe(admin, p.studioId, ficha, email, mismaCompra, !p.soloEstePlan && !p.suelta);
    if (!deApp) return 'no-se-sabe';
    for (const c of deApp) {
      if (c.payment_intent_id === p.cobroActual) continue;
      // Entregado = nada que mirar. Sin preguntar a Stripe: la fila sigue ABIERTA hasta volver a comprar ese plan.
      const { data, error } = await admin.from('recibos').select('id')
        .eq('id', idsDe(c.payment_intent_id).reciboId).eq('studio_id', p.studioId).maybeSingle();
      if (error) return 'no-se-sabe';
      if (data) continue;
      let cobro: Awaited<ReturnType<CobrosDeApp['leer']>>;
      try {
        cobro = await p.app.leer(c.payment_intent_id);
      } catch (e) {
        // De una cuenta que ya no es la conectada (Stripe reconectado, prueba/real): desde aquí no se puede pagar.
        if (sesionNoExisteEnStripe(e)) continue;
        throw e;
      }
      const { status, reembolsado } = cobro;
      if (status === 'canceled') continue;
      // La marca de devuelto está desde que se pide el reembolso: solo lo suelta uno completado.
      if (status === 'succeeded' && reembolsado) {
        const devuelto = p.devolucion ? await p.devolucion({ id: c.payment_intent_id, payment_intent: c.payment_intent_id, amount_total: cobro.importeCentimos }) : 'devuelto';
        if (devuelto === 'devuelto') continue;
        if (devuelto === 'no-se-sabe') return 'no-se-sabe';
      }
      if (status === 'succeeded' || status === 'processing' || status === 'requires_capture') {
        p.alEncontrarPagado?.({
          canal: c.canal, referencia: c.payment_intent_id, sesionClaseId: c.sesion_id ?? null,
          creadoS: cobro.creado ?? null, cobrado: status === 'succeeded',
        });
        return 'ya-pagada';
      }
      if (!p.cobroActual) continue;
      const cerrado = await p.app.cerrar(c.canal, c.id, c.payment_intent_id);
      if (cerrado !== 'cerrado') return cerrado === 'pagado' ? 'ya-pagada' : 'no-se-sabe';
    }
    return 'libre';
  } catch (e) {
    console.error('[cuota-un-solo-cobro]', e instanceof Error ? e.message : e);
    return 'no-se-sabe';
  }
}
