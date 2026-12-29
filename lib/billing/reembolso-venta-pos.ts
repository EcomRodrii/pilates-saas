/**
 * Deja una venta de Caja cobrada por Stripe como diga Stripe AHORA. Lo llaman el aviso (`app/api/stripe/webhook`) y la
 * conciliación (`lib/inngest/conciliar-reembolsos.ts`).
 *
 * No se fía de la foto que trae el evento (puede llegar tarde, repetido o desordenado): relee el cargo y sus reembolsos y
 * solo cuenta los `succeeded`. Con alguno sin resolver no escribe nada; vendrá otro evento o la siguiente conciliación.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { procesarReembolsoVentaPos, type Fuente, type ResultadoProcesado } from './procesar-reembolso.ts';
import { seguirCreditosAlRecibo } from './creditos-recibo-server.ts';

type Cuenta = { stripeAccount: string } | undefined;
export interface LecturaStripe {
  charges: {
    retrieve(id: string, params: object, opts: Cuenta): PromiseLike<{
      id: string; amount: number; currency: string; payment_intent: string | { id: string } | null;
    }>;
  };
  refunds: {
    list(params: { charge: string; limit: number }, opts: Cuenta): PromiseLike<{
      has_more: boolean; data: { amount: number; currency: string; status: string | null }[];
    }>;
  };
}

const SIN_EFECTO: ResultadoProcesado = { ok: true, huboEfecto: false };

export async function sincronizarReembolsoVentaPos(
  admin: SupabaseClient,
  stripe: LecturaStripe,
  p: {
    studioId: string; paymentIntentId: string; chargeId: string;
    /** Sin ella, la cuenta de la plataforma. */
    stripeAccount?: string;
    /** El evento dice que un reembolso falló o se anuló: solo entonces puede BAJAR lo apuntado. */
    fallido?: boolean;
    fuente: Fuente;
  },
): Promise<ResultadoProcesado> {
  const opts: Cuenta = p.stripeAccount ? { stripeAccount: p.stripeAccount } : undefined;
  let cargo, lista;
  try {
    cargo = await stripe.charges.retrieve(p.chargeId, {}, opts);
    lista = await stripe.refunds.list({ charge: p.chargeId, limit: 100 }, opts);
  } catch (e) {
    return { ok: false, huboEfecto: false, error: e instanceof Error ? e.message : String(e) };
  }
  if (lista.has_more) return { ok: false, huboEfecto: false, error: 'Demasiados reembolsos para comprobarlos' };
  const pi = typeof cargo.payment_intent === 'string' ? cargo.payment_intent : cargo.payment_intent?.id;
  if (pi !== p.paymentIntentId || cargo.currency !== 'eur') return SIN_EFECTO;

  const confirmado = lista.data.filter((r) => r.status === 'succeeded' && r.currency === 'eur').reduce((s, r) => s + r.amount, 0);
  const total = confirmado >= cargo.amount;
  const { data: venta, error } = await admin.from('ventas_pos')
    .select('id, recibo_id, devuelta_en, importe_devuelto')
    .eq('studio_id', p.studioId).eq('stripe_payment_intent_id', p.paymentIntentId).maybeSingle();
  if (error) return { ok: false, huboEfecto: false, error: error.message };

  let bajado = false;
  if (p.fallido && venta && !total
    && (venta.devuelta_en || Math.round(Number(venta.importe_devuelto ?? 0) * 100) > confirmado)) {
    const { error: e } = await admin.from('ventas_pos')
      .update({ devuelta_en: null, importe_devuelto: confirmado / 100 })
      .eq('id', venta.id).eq('studio_id', p.studioId);
    if (e) return { ok: false, huboEfecto: false, error: e.message };
    bajado = true;
    if (venta.recibo_id) await seguirCreditosAlRecibo(admin, { studioId: p.studioId, reciboId: venta.recibo_id as string });
  }
  // Con alguno sin resolver no se apunta nada. Va DESPUÉS de bajar: deshacer un fallido no puede esperar a otro
  // pendiente, porque el evento de ese pendiente ya no vendrá como fallo.
  if (lista.data.some((r) => !['succeeded', 'failed', 'canceled'].includes(r.status ?? ''))) return { ok: true, huboEfecto: bajado };
  if (confirmado === 0) return { ok: true, huboEfecto: bajado };

  const r = await procesarReembolsoVentaPos(admin, {
    studioId: p.studioId, paymentIntentId: p.paymentIntentId,
    charge: { id: cargo.id, refunded: total, amount: cargo.amount, amountRefunded: confirmado },
    fuente: p.fuente,
  });
  if (!r.ok || !venta) return r;

  // La referencia (cargo + acumulado) puede estar ocupada por un intento que falló y se deshizo: entonces no se anota
  // otra fila, pero la venta sí tiene que decir lo devuelto. Cifra recién leída, solo sube: repetir no suma nada.
  const euros = confirmado / 100;
  const { error: errSubir } = await admin.from('ventas_pos').update({ importe_devuelto: euros })
    .eq('id', venta.id).eq('studio_id', p.studioId).or(`importe_devuelto.is.null,importe_devuelto.lt.${euros}`);
  if (errSubir) return { ok: false, huboEfecto: r.huboEfecto, error: errSubir.message };
  if (total) {
    const { error: errFecha } = await admin.from('ventas_pos').update({ devuelta_en: new Date().toISOString() })
      .eq('id', venta.id).eq('studio_id', p.studioId).is('devuelta_en', null);
    if (errFecha) return { ok: false, huboEfecto: r.huboEfecto, error: errFecha.message };
    if (venta.recibo_id) await seguirCreditosAlRecibo(admin, { studioId: p.studioId, reciboId: venta.recibo_id as string });
  }
  return { ok: true, huboEfecto: r.huboEfecto || bajado };
}
