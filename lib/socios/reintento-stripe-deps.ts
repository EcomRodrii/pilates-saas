import 'server-only';
import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { DepsReintento } from './reintento-stripe.ts';
import type { TerceroPendiente } from './terceros-supresion.ts';

// `DEVUELTO` también: un recibo devuelto se puede volver a cobrar.
const VIVOS = ['PENDIENTE', 'EN_CURSO', 'FALLIDO', 'DEVUELTO'];
/**
 * SEPA: 8 semanas en general y 13 meses si el adeudo no estaba autorizado
 * (https://docs.stripe.com/payments/sepa-debit#disputes). Los 425 días son un margen nuestro contado desde el cargo,
 * no una garantía de que no pueda llegar nada más. Un cargo disputado bloquea siempre, tenga la edad que tenga.
 */
const PLAZO_DEVOLUCION_SEPA_MS = 425 * 24 * 60 * 60 * 1000;

/** Las lecturas y escrituras reales. La única escritura en la base es la lista de pendientes de ESA fila. */
export function depsReintento(admin: SupabaseClient, stripe: Stripe, supresionId: string): Omit<DepsReintento, 'anotarIntento' | 'anotarConfirmacion'> {
  const exigir = <T>(r: { data: T; error: unknown }): T => { if (r.error) throw new Error('lectura'); return r.data; };
  return {
    async leer() {
      const s = exigir(await admin.from('supresiones').select('studio_id, socio_id, ejecutada_en, terceros_pendientes, xmin')
        .eq('id', supresionId).maybeSingle()) as { studio_id: string; socio_id: string; ejecutada_en: string | null; terceros_pendientes: unknown; xmin: string } | null;
      if (!s) return null;
      const ficha = exigir(await admin.from('socios').select('borrado_en').eq('id', s.socio_id).eq('studio_id', s.studio_id).maybeSingle()) as { borrado_en: string | null } | null;
      const e = exigir(await admin.from('studios').select('stripe_account_id, stripe_account_id_anterior').eq('id', s.studio_id).maybeSingle()) as
        { stripe_account_id: string | null; stripe_account_id_anterior: string | null } | null;
      return {
        studioId: s.studio_id, socioId: s.socio_id, ejecutadaEn: s.ejecutada_en, fichaBorrada: !!ficha?.borrado_en,
        pendientes: Array.isArray(s.terceros_pendientes) ? (s.terceros_pendientes as TerceroPendiente[]) : [],
        cuentas: [e?.stripe_account_id, e?.stripe_account_id_anterior].filter((c): c is string => !!c),
        version: String(s.xmin),
      };
    },
    async tieneCobrosVivos(studioId, socioId) {
      const recibos = exigir(await admin.from('recibos').select('id').eq('studio_id', studioId).eq('socio_id', socioId).in('estado', VIVOS).limit(1));
      return !!(recibos as unknown[] | null)?.length;
    },
    async enOtraFicha(cliente, socioId) {
      return !!(exigir(await admin.from('socios').select('id').eq('stripe_customer_id', cliente).neq('id', socioId).limit(1)) as unknown[] | null)?.length;
    },
    async cliente(id, stripeAccount) {
      const c = await stripe.customers.retrieve(id, undefined, { stripeAccount });
      if ('deleted' in c && c.deleted) return { borrado: true, socioId: null, studioId: null };
      const m = (c as Stripe.Customer).metadata;
      return { borrado: false, socioId: m?.socioId ?? null, studioId: m?.studioId ?? null };
    },
    async clienteConCobrosVivos(customer, stripeAccount) {
      const opciones = { stripeAccount };
      const subs = await stripe.subscriptions.list({ customer, status: 'all', limit: 100 }, opciones);
      if (subs.has_more || subs.data.some((s) => s.status !== 'canceled' && s.status !== 'incomplete_expired')) return true;
      const pagos = await stripe.paymentIntents.list({ customer, limit: 100 }, opciones);
      if (pagos.has_more || pagos.data.some((p) => p.status !== 'succeeded' && p.status !== 'canceled')) return true;
      // Un calendario sin empezar aún no tiene suscripción ni factura.
      const calendarios = await stripe.subscriptionSchedules.list({ customer, limit: 100 }, opciones);
      if (calendarios.has_more || calendarios.data.some((c) => c.status === 'not_started' || c.status === 'active')) return true;
      // Un cargo ya cobrado puede moverse: disputado, o SEPA todavía en plazo de devolución.
      const cargos = await stripe.charges.list({ customer, limit: 100 }, opciones);
      if (cargos.has_more || cargos.data.some((c) => c.disputed
        || (c.payment_method_details?.type === 'sepa_debit' && c.status !== 'failed' && Date.now() - c.created * 1000 < PLAZO_DEVOLUCION_SEPA_MS))) return true;
      for (const status of ['draft', 'open', 'uncollectible'] as const) {
        if ((await stripe.invoices.list({ customer, status, limit: 1 }, opciones)).data.length) return true;
      }
      return (await stripe.checkout.sessions.list({ customer, status: 'open', limit: 1 }, opciones)).data.length > 0;
    },
    async borrar(id, stripeAccount) {
      await stripe.customers.del(id, undefined, { stripeAccount });
    },
    async guardar(version, despues) {
      // Solo la lista, y solo si nadie ha tocado la fila. No escribe `terceros_revisados_en` ni `…verificados_en`.
      // Se compara `xmin` y no la lista: el filtro viaja en la URL, y con unas cien entradas la puerta la rechaza.
      const { data, error } = await admin.from('supresiones').update({ terceros_pendientes: despues })
        .eq('id', supresionId).eq('xmin', version).select('id');
      return !error && !!data?.length;
    },
  };
}
