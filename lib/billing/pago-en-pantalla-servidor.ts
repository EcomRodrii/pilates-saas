import 'server-only';
import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import { piDeClientSecret } from '@/lib/billing/estado-pago-publico';
import { CODIGO_PAGO_EN_CURSO } from '@/lib/billing/pago-en-curso';
import {
  CODIGO_PAGADO_OTRO_CORREO, MENSAJE_PAGO_DE_CLASE_EN_CURSO, MENSAJE_PAGO_DE_PANTALLA_OTRO_CORREO, MENSAJE_PAGO_DE_PANTALLA_SIN_CERRAR, MENSAJE_PAGO_DE_PANTALLA_SIN_COMPROBAR,
} from '@/lib/billing/pago-de-clase';
import { abandonarPagoDeClase } from '@/lib/billing/pago-de-clase-servidor';
import { MENSAJE_DEVOLUCION_SIN_CONFIRMAR, queHacerConRepetidoDeApp } from '@/lib/billing/devolucion-del-pago';
import { sesionNoExisteEnStripe } from '@/lib/billing/pago-online-al-cobrar-a-mano';

// ─────────────────────────────────────────────────────────────────────────────
// El cobro de una CLASE que esta pantalla ya había empezado, mirado en Stripe ANTES que nada (29-dic-2026).
//
// Vuelve a «Tus datos» y continúa: la ruta la trataba como a alguien que llega de nuevas. Si el primer cobro se había
// hecho y la respuesta se perdió, la plaza la ocupaba ELLA, y se le contestaba «se acaba de llenar, no te hemos cobrado
// nada»; lo mismo con «ya la tienes reservada», la prueba ya usada o cualquier otro no de los que van antes de mirar el
// pago. Y si lo dejó en la verificación del banco, se le pedía esperar diez minutos por un cobro que era el suyo.
//
// Quien manda el client_secret es quien tiene ese cobro en su pantalla: es lo que lo hace SUYO (en /reservar no hay
// sesión, y un correo escrito no demuestra nada). Sin él —recargó la página, otro dispositivo— no se mira ni se cancela
// nada desde aquí: sigue mandando `prepararPagoDeClase`.
// ─────────────────────────────────────────────────────────────────────────────

/** Lo que se contesta sin seguir. `null`: la petición sigue como siempre. */
export type CortePorPagoEnPantalla = { status: 409 | 503; cuerpo: { error: string; codigo: string; pi?: string } } | null;

const corte = (status: 409 | 503, codigo: string, error: string, pi?: string): CortePorPagoEnPantalla =>
  ({ status, cuerpo: { error, codigo, ...(pi ? { pi } : {}) } });

/** El cuerpo de la petición, sin validar todavía: esto va antes que cualquier otra comprobación. */
export async function revisarPagoEnPantalla(admin: SupabaseClient, stripe: Stripe, body: {
  studioId?: unknown; sesionId?: unknown; socioEmail?: unknown;
  /** El client_secret del cobro que tiene en pantalla. */
  pagoAnterior?: unknown;
  /** Ha vuelto atrás y continúa: deja el pago que tenía a medias en su banco. Un reintento sobre el mismo cobro NO lo manda. */
  abandonaPagoAnterior?: unknown;
}): Promise<CortePorPagoEnPantalla> {
  const texto = (v: unknown) => (typeof v === 'string' && v ? v : null);
  const [studioId, sesionId, secreto] = [texto(body.studioId), texto(body.sesionId), texto(body.pagoAnterior)];
  const piId = piDeClientSecret(secreto);
  if (!studioId || !sesionId || !piId) return null;

  const { data: studio, error } = await admin.from('studios').select('stripe_account_id').eq('id', studioId).maybeSingle();
  if (error) return corte(503, 'error', MENSAJE_PAGO_DE_PANTALLA_SIN_COMPROBAR);
  const cuenta = (studio?.stripe_account_id as string | null | undefined) ?? null;
  if (!cuenta) return null; // Sin Stripe conectado tampoco se cobra: lo dice la ruta.

  let pi: Stripe.PaymentIntent;
  try {
    pi = await stripe.paymentIntents.retrieve(piId, { expand: ['latest_charge'] }, { stripeAccount: cuenta });
  } catch (e) {
    // No existe en esta cuenta: nadie puede pagarlo. Cualquier otro fallo es «no se sabe».
    return sesionNoExisteEnStripe(e) ? null : corte(503, 'error', MENSAJE_PAGO_DE_PANTALLA_SIN_COMPROBAR);
  }
  const md = pi.metadata ?? {};
  if (pi.client_secret !== secreto || md.origen !== 'plan_web_embebido' || md.studioId !== studioId || md.sesionId !== sesionId) return null;

  const suPago = () => {
    // Con otro correo puede ser otra persona (paga ahora la de una amiga): se le dice que el primero está hecho, pero la
    // pantalla no puede dar por buena la plaza de quien paga ahora.
    const a = md.socioEmail?.trim().toLowerCase();
    const b = texto(body.socioEmail)?.trim().toLowerCase();
    return a && b && a !== b
      ? corte(409, CODIGO_PAGADO_OTRO_CORREO, MENSAJE_PAGO_DE_PANTALLA_OTRO_CORREO)
      : corte(409, CODIGO_PAGO_EN_CURSO, MENSAJE_PAGO_DE_CLASE_EN_CURSO, pi.id);
  };

  switch (await queHacerConRepetidoDeApp(stripe, cuenta, pi, new Date())) {
    case 'pagado': return suPago();
    case 'sin-confirmar': return corte(503, 'error', MENSAJE_DEVOLUCION_SIN_CONFIRMAR);
    case 'no-se-sabe': return corte(503, 'error', MENSAJE_PAGO_DE_PANTALLA_SIN_COMPROBAR);
    case 'en-curso':
    case 'cancelar-y-nuevo': {
      if (body.abandonaPagoAnterior !== true) return null;
      const r = await abandonarPagoDeClase(admin, stripe, cuenta, studioId, pi.id);
      if (r === 'pagado') return suPago();
      return r === 'cerrado' ? null : corte(503, 'error', MENSAJE_PAGO_DE_PANTALLA_SIN_CERRAR);
    }
    // Pagable, cancelado o devuelto entero: seguro que no hay un cobro hecho, y ya se resuelve más abajo en la ruta.
    default: return null;
  }
}
