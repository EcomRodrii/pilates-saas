// Pone en el cliente de Stripe de quién es (`socioId`, `studioId`), que es lo único que mira la supresión para borrarlo
// sola (app/api/socios/eliminar). El Checkout alojado y la compra como invitada lo crean sin ese dato. Quien llama
// garantiza que está demostrado que pagó ella. Best-effort: sin marca, la supresión lo deja para revisar a mano.
import * as Sentry from '@sentry/nextjs';
import type Stripe from 'stripe';

/** Solo clientes de compras nuevas: uno antiguo pudo guardarse antes de exigir que pagara ella. */
export const ANTIGUEDAD_MAXIMA_S = 48 * 3600;

export async function marcarClienteDeStripe(
  stripe: Stripe,
  d: { customerId: string; socioId: string; studioId: string; stripeAccount: string | null | undefined },
  ahoraS: number = Date.now() / 1000,
): Promise<boolean> {
  const opciones = d.stripeAccount ? { stripeAccount: d.stripeAccount } : undefined;
  try {
    const cliente = await stripe.customers.retrieve(d.customerId, undefined, opciones);
    if ('deleted' in cliente && cliente.deleted) return false;
    const c = cliente as Stripe.Customer;
    const { socioId, studioId } = c.metadata ?? {};
    // Ya tiene dueño (este u otro) o es de otro estudio: no se reescribe.
    if (socioId || (studioId && studioId !== d.studioId)) return false;
    if (!c.created || ahoraS - c.created > ANTIGUEDAD_MAXIMA_S) return false;
    await stripe.customers.update(d.customerId, { metadata: { socioId: d.socioId, studioId: d.studioId } }, opciones);
    return true;
  } catch (e) {
    Sentry.captureMessage('[stripe] cliente sin marcar: la supresión no podrá borrarlo sola', {
      level: 'warning', tags: { area: 'cobros' }, extra: { studioId: d.studioId, detalle: String(e) },
    });
    return false;
  }
}
