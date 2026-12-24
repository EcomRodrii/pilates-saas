// Una sola forma de pagar a la vez la cuota de una persona (I-033). Dos pestañas eran dos sesiones de Stripe pagables
// y dos cargos, y la base solo admite entregar una. Antes de crear la sesión se mira que no haya una pagada y sin
// entregar (webhook que aún no ha llegado); después de crearla se caducan TODAS las demás de cuota de esa persona
// —cualquier plan mensual, cualquier código—, así que solo queda pagable la que se devuelve.
//
// Con `soloEstePlan` la misma regla protege un BONO: nunca dos cobros pagables del MISMO bono. Otro bono, u otro igual
// una vez entregado el anterior, sí se puede comprar: comprar dos a propósito es legítimo.
//
// Vale para los DOS canales: la web abre sesiones de Checkout y la app, PaymentIntents anotados en
// `compras_plan_abiertas` / `pagos_clase`. Cada canal, ya creado y anotado el suyo, cierra todo lo demás: así al
// menos uno de dos simultáneos ve al otro (en el peor caso se cierran los dos, nunca quedan dos pagables).
//
// Sin base de datos propia: las sesiones las da Stripe y los cobros de la app, esas dos tablas. La identidad es la
// ficha verificada por la sesión o el correo confirmado con su código — nunca un correo escrito sin más, que dejaría
// caducar el pago de otra persona.

import type { SupabaseClient } from '@supabase/supabase-js';
import { idsDe } from './entregar-plan-comprado.ts';
import { escaparLike } from '../escapar-like.ts';
import { esTablaQueFalta } from '../db/tabla-que-falta.ts';
import { sesionNoExisteEnStripe } from './pago-online-al-cobrar-a-mano.ts';

export type CobroPrevio = 'libre' | 'ya-pagada' | 'no-se-sabe';

export interface SesionDeCuota {
  id: string;
  status?: string | null;
  payment_status?: string | null;
  customer_email?: string | null;
  metadata?: Record<string, string> | null;
}

export interface SesionesStripe {
  list(
    params: { status: 'open' | 'complete'; created: { gte: number }; limit: number },
    opciones: { stripeAccount: string },
  ): AsyncIterable<SesionDeCuota>;
  expire(id: string, params: undefined, opciones: { stripeAccount: string }): PromiseLike<unknown>;
  retrieve(id: string, params: undefined, opciones: { stripeAccount: string }): PromiseLike<SesionDeCuota>;
}

/** Los cobros de cuota de la app (PaymentIntents). Sus cierres los ponen sus dueños: cancelan y devuelven lo retenido. */
export interface CobrosDeApp {
  leer(paymentIntentId: string): Promise<{ status: string; reembolsado: boolean }>;
  /** `compra` = fila de `compras_plan_abiertas`; `clase` = de `pagos_clase`. */
  cerrar(canal: 'compra' | 'clase', filaId: string, paymentIntentId: string): Promise<'cerrado' | 'pagado' | 'no-se-sabe'>;
}

// Una sesión de Checkout vive como mucho 24 h.
const VIDA_SESION_S = 25 * 3600;
// Stripe las da de la más nueva a la más vieja: pasado el techo quedan sin mirar las antiguas, nunca las pestañas
// recientes. No se corta la venta por volumen: un estudio con muchos pagos se quedaría sin vender cuotas.
export const TECHO_SESIONES_DE_CUOTA = 1000;

/** `null` = no se ha podido leer. `soloPlanId`: solo los cobros de ese plan (bono); sin él, los de cuota. */
async function cobrosDeAppDe(admin: SupabaseClient, studioId: string, socioId: string, soloPlanId: string | null) {
  const [compras, clases] = await Promise.all([
    admin.from('compras_plan_abiertas').select('id, plan_id, payment_intent_id')
      .eq('studio_id', studioId).eq('socio_id', socioId).eq('estado', 'ABIERTA'),
    admin.from('pagos_clase').select('id, plan_id, payment_intent_id, referencia_stripe')
      .eq('studio_id', studioId).eq('socio_id', socioId).in('estado', ['ABIERTO', 'PAGADO']),
  ]);
  if ((compras.error && !esTablaQueFalta(compras.error)) || (clases.error && !esTablaQueFalta(clases.error))) return null;
  type Fila = { id: string; plan_id: string; payment_intent_id: string | null; referencia_stripe?: string | null };
  const filas = [
    ...((compras.data ?? []) as Fila[]).map((f) => ({ ...f, canal: 'compra' as const })),
    // Las de Checkout hospedado son sesiones: ya salen en la lista de Stripe.
    ...((clases.data ?? []) as Fila[]).filter((f) => !f.referencia_stripe?.startsWith('cs_')).map((f) => ({ ...f, canal: 'clase' as const })),
  ].flatMap((f) => (f.payment_intent_id ? [{ ...f, payment_intent_id: f.payment_intent_id }] : []));
  if (filas.length === 0) return [];
  if (soloPlanId) return filas.filter((f) => f.plan_id === soloPlanId);
  const { data, error } = await admin.from('planes_tarifa').select('id')
    .eq('studio_id', studioId).eq('tipo', 'MENSUAL').in('id', [...new Set(filas.map((f) => f.plan_id))]);
  if (error) return null;
  const cuotas = new Set((data ?? []).map((p) => p.id as string));
  return filas.filter((f) => cuotas.has(f.plan_id));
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
  },
): Promise<CobroPrevio> {
  if (!p.socioId && !p.emailVerificado) return 'libre';
  const opciones = { stripeAccount: p.cuenta };
  const created = { gte: Math.floor((p.ahoraMs ?? Date.now()) / 1000) - VIDA_SESION_S };
  const email = p.emailVerificado?.toLowerCase() ?? null;
  let ficha = p.socioId;
  const esSuya = (s: SesionDeCuota) => {
    const m = s.metadata ?? {};
    // `planId`: las sesiones abiertas antes de marcar las cuotas con `cuota`.
    const mismaCompra = m.planId === p.planId || (!p.soloEstePlan && m.cuota === '1');
    if (s.id === p.cobroActual || m.studioId !== p.studioId || m.reciboId || !mismaCompra) return false;
    // Con ficha en la sesión manda la ficha; sin ella (la abrió sin entrar), su correo confirmado.
    return m.socioId ? m.socioId === ficha : !!email && s.customer_email?.toLowerCase() === email;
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
    if (p.cobroActual) {
      for (const s of await suyas('open')) {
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
      if (!data) return 'ya-pagada';
    }
    const deApp = ficha ? await cobrosDeAppDe(admin, p.studioId, ficha, p.soloEstePlan ? p.planId : null) : [];
    if (!deApp) return 'no-se-sabe';
    for (const c of deApp) {
      if (c.payment_intent_id === p.cobroActual) continue;
      // Entregado = nada que mirar. Sin preguntar a Stripe: la fila sigue ABIERTA hasta volver a comprar ese plan.
      const { data, error } = await admin.from('recibos').select('id')
        .eq('id', idsDe(c.payment_intent_id).reciboId).eq('studio_id', p.studioId).maybeSingle();
      if (error) return 'no-se-sabe';
      if (data) continue;
      let cobro: { status: string; reembolsado: boolean };
      try {
        cobro = await p.app.leer(c.payment_intent_id);
      } catch (e) {
        // De una cuenta que ya no es la conectada (Stripe reconectado, prueba/real): desde aquí no se puede pagar.
        if (sesionNoExisteEnStripe(e)) continue;
        throw e;
      }
      const { status, reembolsado } = cobro;
      if (status === 'canceled' || (status === 'succeeded' && reembolsado)) continue;
      if (status === 'succeeded') return 'ya-pagada';
      if (status === 'processing' || status === 'requires_capture') return 'ya-pagada';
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
