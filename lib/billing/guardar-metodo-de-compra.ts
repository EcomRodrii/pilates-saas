// ─────────────────────────────────────────────────────────────────────────────
// Guardar la tarjeta (Customer + PaymentMethod) tras un cobro exitoso, en UN
// SOLO SITIO — mismo patrón que confirmar-cobro.ts (F-12/F-13).
//
// Auditoría 26ª pasada, P-2. Antes esto vivía duplicado en las dos ramas del
// webhook (checkout.session.completed y payment_intent.succeeded del checkout
// embebido) y el conciliador — que es el camino REAL en 4 de cada 6 cobros
// (cabecera de lib/inngest/conciliar-cobros.ts) — no lo hacía en absoluto.
// Resultado medido en producción: 16 de 16 suscripciones MENSUAL activas sin
// ningún método de pago guardado, 0 socias con tarjeta guardada. La renovación
// automática, que es el modelo de negocio, no había cobrado a nadie nunca.
//
// Dos matices que el helper preserva EXPLÍCITAMENTE en vez de colapsarlos:
//
//  1. El guard de identidad (`exigirIdentidadDemostrada`). En Modo A (Checkout
//     Session) el `socioId` de la metadata ya viene verificado por quien creó
//     la sesión (JWT o fila de recibo en BD) — no hace falta guard. En Modo B
//     (checkout embebido) una compra de invitada puede resolver por email una
//     ficha que YA EXISTÍA (auditoría 25-ago): sin el guard, cualquiera que
//     supiera el email de una socia real podía dejarle SU tarjeta guardada.
//     Ver lib/billing/identidad-compra.ts.
//
//  2. Best-effort para quien llama. ⚠️ Ni el webhook ni el conciliador
//     reintentan: el webhook contesta 200 a Stripe ANTES de procesar, así que
//     un 5xx no provoca ningún reintento (se creyó que sí, y cortar la rama
//     dejaba la compra sin reservar la plaza ni recibo). Los dos dejan el fallo
//     en Sentry y siguen — el bono ya entregado no puede tumbarse porque falle
//     el remate. Por eso esta función NUNCA lanza: devuelve un resultado y el
//     llamador decide qué hacer con un fallo.
// ─────────────────────────────────────────────────────────────────────────────
import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import { hayQueConsultarTipo, metodoReutilizableDe, type PaymentIntentReutilizable } from './metodo-reutilizable.ts';
import { guardarCaducidadTarjeta } from './caducidad-tarjeta.ts';
import { identidadDemostradaEnCompra } from './identidad-compra.ts';
import { marcarClienteDeStripe } from './marcar-cliente-stripe.ts';

export type ResultadoGuardarMetodo =
  | { ok: true; guardado: boolean }
  | { ok: false; guardado: false; motivo: string };

export async function guardarMetodoDeCompra(
  admin: SupabaseClient,
  stripe: Stripe,
  args: {
    studioId: string | null | undefined;
    socioId: string | null | undefined;
    customerId: string | null | undefined;
    stripeAccount: string | null | undefined;
    /**
     * Uno de los dos, nunca ninguno ni los dos:
     *  - `paymentIntentId`: solo tenemos el id (Modo A) — se recupera y se
     *    expande `payment_method`, igual que hacía el webhook.
     *  - `paymentIntent`: ya tenemos el objeto vivo (Modo B: el propio evento
     *    YA ES el PaymentIntent, o el conciliador ya lo cargó del listado).
     */
    paymentIntentId?: string | null;
    paymentIntent?: PaymentIntentReutilizable | null;
    /** Ver el punto 1 de la cabecera. `false` en Modo A (ya viene verificado). */
    exigirIdentidadDemostrada: boolean;
    /** Solo se leen si `exigirIdentidadDemostrada`. */
    socioIdVerificado?: string | null;
    fichaCreada?: boolean;
    /**
     * El cliente nació EN ESTA compra y no llegó por un enlace que se pueda reenviar. Solo así se marca como suyo: uno
     * reutilizado de la ficha pudo guardarse sin probar quién pagaba.
     */
    clienteDeEstaCompra?: boolean;
  },
): Promise<ResultadoGuardarMetodo> {
  if (!args.socioId || !args.studioId || typeof args.customerId !== 'string') {
    return { ok: true, guardado: false };
  }

  const demostrada = identidadDemostradaEnCompra({
    socioIdVerificado: args.socioIdVerificado, fichaCreada: args.fichaCreada ?? false,
  });
  if (args.exigirIdentidadDemostrada && !demostrada) return { ok: true, guardado: false };

  // Antes de mirar el método: un Bizum no se guarda, pero su cliente también es suyo. Con `demostrada` y no con
  // `exigirIdentidadDemostrada`: quien no la exige (conciliador) no la ha probado.
  if (demostrada && args.clienteDeEstaCompra) {
    await marcarClienteDeStripe(stripe, {
      customerId: args.customerId, socioId: args.socioId, studioId: args.studioId, stripeAccount: args.stripeAccount,
    });
  }

  let pi: PaymentIntentReutilizable;
  if (args.paymentIntent) {
    pi = args.paymentIntent;
  } else if (args.paymentIntentId) {
    try {
      pi = await stripe.paymentIntents.retrieve(
        args.paymentIntentId,
        // Expandido a propósito: sin el objeto no se sabe con qué método se
        // pagó DE VERDAD, solo qué métodos se ofrecieron (ver metodo-reutilizable.ts).
        { expand: ['payment_method'] },
        args.stripeAccount ? { stripeAccount: args.stripeAccount } : undefined,
      );
    } catch (e) {
      return { ok: false, guardado: false, motivo: `no se pudo recuperar el PaymentIntent: ${String(e)}` };
    }
  } else {
    return { ok: true, guardado: false };
  }

  // ⚠️ El checkout embebido usa `automatic_payment_methods`: el evento y el
  // listado del conciliador traen el método como id y `payment_method_types`
  // con TODO lo ofrecido (`['card','link',…]`). Sin el tipo real,
  // `metodoReutilizableDe` no se arriesga y no guardaba NADA — ni una tarjeta
  // pagada con tarjeta —, así que la cuota comprada ahí no se renovaba sola.
  // Se pregunta a Stripe; si no responde, `ok:false` y quien llama lo deja en
  // Sentry (no hay reintento automático: ver el punto 2 de la cabecera).
  if (hayQueConsultarTipo(pi)) {
    try {
      const pm = await stripe.paymentMethods.retrieve(
        pi.payment_method as string,
        {},
        args.stripeAccount ? { stripeAccount: args.stripeAccount } : undefined,
      );
      pi = { ...pi, payment_method: { id: pm.id, type: pm.type } };
    } catch (e) {
      return { ok: false, guardado: false, motivo: `no se pudo recuperar el método de pago: ${String(e)}` };
    }
  }

  const paymentMethodId = metodoReutilizableDe(pi);
  if (!paymentMethodId) return { ok: true, guardado: false };

  const { error } = await admin.from('socios')
    .update({ stripe_customer_id: args.customerId, stripe_payment_method_id: paymentMethodId })
    .eq('id', args.socioId).eq('studio_id', args.studioId);
  if (error) return { ok: false, guardado: false, motivo: error.message };

  // Best-effort SIEMPRE (ver su propia cabecera): el método de pago —lo que
  // importa— ya está guardado; perder la fecha de caducidad es secundario.
  await guardarCaducidadTarjeta(admin, stripe, {
    socioId: args.socioId, studioId: args.studioId, paymentMethodId, stripeAccount: args.stripeAccount,
  });

  return { ok: true, guardado: true };
}
