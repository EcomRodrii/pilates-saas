import 'server-only';
import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import { piDeClientSecret } from '@/lib/billing/estado-pago-publico';
import { CODIGO_PAGO_EN_CURSO } from '@/lib/billing/pago-en-curso';
import {
  CODIGO_PAGADO_OTRO_CORREO, CODIGO_PAGO_A_MEDIAS, MENSAJE_PAGO_ANTERIOR_SIN_CERRAR, MENSAJE_PAGO_DE_CLASE_A_MEDIAS, MENSAJE_PAGO_DE_CLASE_EN_CURSO, MENSAJE_PAGO_DE_PANTALLA_OTRO_CORREO,
  MENSAJE_PAGO_DE_PANTALLA_SIN_CERRAR, MENSAJE_PAGO_DE_PANTALLA_SIN_COMPROBAR,
} from '@/lib/billing/pago-de-clase';
import { MENSAJE_COMPRA_A_MEDIAS, MENSAJE_COMPRA_EN_CURSO } from '@/lib/billing/compra-plan-abierta';
import { cerrarBonoDeSuEspera } from '@/lib/billing/compra-plan-abierta-servidor';
import { abandonarPagoDeClase, cerrarPagoDeClaseVivo, soltarLoDeLaPaginaCaducada } from '@/lib/billing/pago-de-clase-servidor';
import { devolucionDelPago, MENSAJE_DEVOLUCION_SIN_CONFIRMAR, queHacerConRepetidoDeApp } from '@/lib/billing/devolucion-del-pago';
import { cerrarPagoOnlineAntesDeCobrarAMano, sesionNoExisteEnStripe } from '@/lib/billing/pago-online-al-cobrar-a-mano';
import { idsDe } from '@/lib/billing/ids-compra';
import type { Titularidad } from '@/lib/billing/intencion-pago-clase';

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

/** El cuerpo de la petición, sin validar todavía. */
interface CuerpoDePago {
  studioId?: unknown; sesionId?: unknown; socioId?: unknown; socioEmail?: unknown;
  /** El client_secret del cobro que tiene en pantalla. */
  pagoAnterior?: unknown;
  /** Ha vuelto atrás y continúa: deja el pago que tenía a medias en su banco. Un reintento sobre el mismo cobro NO lo manda. */
  abandonaPagoAnterior?: unknown;
  /** El id de la página de pago de Stripe (`cs_…`) que esta pantalla abrió antes. Solo se le entregó a ella. */
  paginaDeStripeAnterior?: unknown;
}

const texto = (v: unknown) => (typeof v === 'string' && v ? v : null);

/** La cuenta de Stripe del estudio. `null`: sin conectar, y entonces tampoco se cobra (lo dice la ruta). */
async function cuentaDe(admin: SupabaseClient, studioId: string): Promise<{ ok: true; cuenta: string | null } | { ok: false }> {
  const { data, error } = await admin.from('studios').select('stripe_account_id').eq('id', studioId).maybeSingle();
  return error ? { ok: false } : { ok: true, cuenta: (data?.stripe_account_id as string | null | undefined) ?? null };
}

/** Con otro correo puede ser otra persona (paga ahora la de una amiga): la pantalla no puede dar por buena la plaza de quien paga ahora. */
function esOtroCorreo(deAntes: string | null | undefined, deAhora: unknown): boolean {
  const [a, b] = [deAntes, texto(deAhora)].map((c) => c?.trim().toLowerCase());
  return !!a && !!b && a !== b;
}

/**
 * Va antes que cualquier otra comprobación. Con `abreOtroCanal` (`cerrarTarjetaAntesDeOtroCanal`) el siguiente cobro nace
 * en la página de Stripe, no aquí: entonces tampoco vale dejarlo pagable, y se mira también la compra sin clase.
 */
export async function revisarPagoEnPantalla(
  admin: SupabaseClient, stripe: Stripe, body: CuerpoDePago, { abreOtroCanal = false }: { abreOtroCanal?: boolean } = {},
): Promise<CortePorPagoEnPantalla> {
  const [studioId, sesionId, secreto] = [texto(body.studioId), texto(body.sesionId), texto(body.pagoAnterior)];
  const piId = piDeClientSecret(secreto);
  if (!studioId || !piId || (!sesionId && !abreOtroCanal)) return null;

  const estudio = await cuentaDe(admin, studioId);
  if (!estudio.ok) return corte(503, 'error', MENSAJE_PAGO_DE_PANTALLA_SIN_COMPROBAR);
  const { cuenta } = estudio;
  if (!cuenta) return null;

  let pi: Stripe.PaymentIntent;
  try {
    pi = await stripe.paymentIntents.retrieve(piId, { expand: ['latest_charge'] }, { stripeAccount: cuenta });
  } catch (e) {
    // No existe en esta cuenta: nadie puede pagarlo. Cualquier otro fallo es «no se sabe».
    return sesionNoExisteEnStripe(e) ? null : corte(503, 'error', MENSAJE_PAGO_DE_PANTALLA_SIN_COMPROBAR);
  }
  const md = pi.metadata ?? {};
  if (pi.client_secret !== secreto || md.origen !== 'plan_web_embebido' || md.studioId !== studioId || (md.sesionId || null) !== sesionId) return null;

  // Una compra sin clase con ficha es de esa ficha, diga lo que diga el correo.
  const suPago = () => ((sesionId || !md.socioId) && esOtroCorreo(md.socioEmail, body.socioEmail)
    ? corte(409, CODIGO_PAGADO_OTRO_CORREO, MENSAJE_PAGO_DE_PANTALLA_OTRO_CORREO)
    : corte(409, CODIGO_PAGO_EN_CURSO, sesionId ? MENSAJE_PAGO_DE_CLASE_EN_CURSO : MENSAJE_COMPRA_EN_CURSO, pi.id));

  const como = await queHacerConRepetidoDeApp(stripe, cuenta, pi, new Date());
  switch (como) {
    case 'pagado': return suPago();
    case 'sin-confirmar': return corte(503, 'error', MENSAJE_DEVOLUCION_SIN_CONFIRMAR);
    case 'no-se-sabe': return corte(503, 'error', MENSAJE_PAGO_DE_PANTALLA_SIN_COMPROBAR);
    // Todavía pagable (la tarjeta se rechazó, o no llegó a pulsar): por el mismo canal ya lo resuelve la ruta más abajo.
    case 'usar':
      if (!abreOtroCanal) return null;
      break;
    case 'en-curso':
    case 'cancelar-y-nuevo':
      if (body.abandonaPagoAnterior === true || (abreOtroCanal && como === 'cancelar-y-nuevo')) break;
      return abreOtroCanal ? corte(409, CODIGO_PAGO_A_MEDIAS, sesionId ? MENSAJE_PAGO_DE_CLASE_A_MEDIAS : MENSAJE_COMPRA_A_MEDIAS) : null;
    // Cancelado o devuelto entero: seguro que no hay un cobro hecho ni nada que pagar.
    default: return null;
  }
  const r = await abandonarPagoDeClase(admin, stripe, cuenta, studioId, pi.id);
  if (r === 'pagado') return suPago();
  return r === 'cerrado' ? null : corte(503, 'error', como === 'usar' ? MENSAJE_PAGO_ANTERIOR_SIN_CERRAR : MENSAJE_PAGO_DE_PANTALLA_SIN_CERRAR);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tarjeta (Payment Element) y Bizum (la página de Stripe) son DOS cobros distintos para la misma compra (29-dic-2026).
//
// Una tarjeta rechazada deja su cobro PAGABLE, y una página de Bizum abandonada se puede aprobar después desde el móvil:
// abrir un canal sin cerrar el otro dejaba dos cobros que se podían completar los dos, y nada los devuelve solo. La regla
// es la de siempre: se cierra lo que es de esta persona, y sin que Stripe confirme que está cerrado no se abre otro.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Va a abrirse la página de Stripe: antes, el cobro con tarjeta de esta compra. El que tiene en pantalla (por su
 * client_secret, aunque haya cambiado el correo) y, con clase, el que siga vivo en su fila de `pagos_clase` aunque la
 * pantalla ya no lo recuerde, con la misma regla que cuando elige otro plan en la hoja de tarjeta: si demuestra que es suyo.
 */
export async function cerrarTarjetaAntesDeOtroCanal(
  admin: SupabaseClient, stripe: Stripe, cuenta: string, body: CuerpoDePago,
  /** `ficha`: la de su sesión, aunque pague sin ella. Solo la mira el bono que empezó para la lista de espera. */
  { ficha, ...quien }: { socioId: string | null; email: string | null; titular: Titularidad; ficha?: string | null },
): Promise<CortePorPagoEnPantalla> {
  const porPantalla = await revisarPagoEnPantalla(admin, stripe, body, { abreOtroCanal: true });
  if (porPantalla) return porPantalla;
  const [studioId, sesionId] = [texto(body.studioId), texto(body.sesionId)];
  if (!studioId || !sesionId || (!quien.socioId && !quien.email)) return null;
  const abandona = body.abandonaPagoAnterior === true;
  const suFicha = quien.socioId ?? ficha;
  const vivo = await cerrarPagoDeClaseVivo(admin, stripe, cuenta, { studioId, sesionId, ...quien, abandona })
    ?? (suFicha ? await cerrarBonoDeSuEspera(admin, stripe, cuenta, { studioId, sesionId, socioId: suFicha, abandona }) : null);
  return vivo ? corte(vivo.status, vivo.codigo, vivo.error, 'pi' in vivo ? vivo.pi : undefined) : null;
}

/**
 * La página de Stripe que esta pantalla abrió antes: si se pagó y aún no se ha entregado, no se abre otro cobro; si sigue
 * abierta, se caduca, y con ella el Bizum que esperara en el móvil. Su id solo lo recibió esta pantalla: es lo que la hace
 * SUYA, igual que el client_secret. La que abrió en otro dispositivo la conoce la intención de esa clase
 * (`abrirIntencion`), que solo la cierra a quien demuestra que es suya.
 */
export async function cerrarPaginaDeStripeAnterior(admin: SupabaseClient, stripe: Stripe, body: CuerpoDePago): Promise<CortePorPagoEnPantalla> {
  const [studioId, sesionId, id, socioId] = [texto(body.studioId), texto(body.sesionId), texto(body.paginaDeStripeAnterior), texto(body.socioId)];
  if (!studioId || !id || !/^cs_[A-Za-z0-9_]+$/.test(id)) return null;
  const sinComprobar = () => corte(503, 'error', MENSAJE_PAGO_DE_PANTALLA_SIN_COMPROBAR);
  const estudio = await cuentaDe(admin, studioId);
  if (!estudio.ok) return sinComprobar();
  const { cuenta } = estudio;
  if (!cuenta) return null;
  const consultar = (sesion: string) => stripe.checkout.sessions.retrieve(sesion, undefined, { stripeAccount: cuenta });

  let pagina: Stripe.Checkout.Session;
  try { pagina = await consultar(id); } catch (e) { return sesionNoExisteEnStripe(e) ? null : sinComprobar(); }
  const md = pagina.metadata ?? {};
  if (md.studioId !== studioId || md.reciboId || (md.sesionId || null) !== sesionId || (socioId && md.socioId && md.socioId !== socioId)) return null;

  if (pagina.status === 'open') {
    const cierre = await cerrarPagoOnlineAntesDeCobrarAMano(id, {
      consultar, cerrar: (sesion) => stripe.checkout.sessions.expire(sesion, undefined, { stripeAccount: cuenta }),
    });
    if (cierre.tipo === 'NO_SE_SABE') return corte(503, 'error', MENSAJE_PAGO_ANTERIOR_SIN_CERRAR);
    if (cierre.tipo === 'SEGUIR') {
      await soltarLoDeLaPaginaCaducada(admin, studioId, pagina);
      return null;
    }
    try { pagina = await consultar(id); } catch { return sinComprobar(); }
  }
  if (pagina.status === 'expired') return null;
  if (pagina.status !== 'complete') return sinComprobar();
  // Pagada. Con su recibo ya está entregada: lo que pague ahora es otra compra, y decide la ruta.
  const { data: recibo, error } = await admin.from('recibos').select('id').eq('id', idsDe(id).reciboId).eq('studio_id', studioId).maybeSingle();
  if (error) return sinComprobar();
  if (recibo) return null;
  const devolucion = await devolucionDelPago(stripe, cuenta, pagina);
  if (devolucion === 'devuelto') return null;
  if (devolucion === 'no-se-sabe') return corte(503, 'error', MENSAJE_DEVOLUCION_SIN_CONFIRMAR);
  if (!sesionId) return corte(409, 'ya-pagado', MENSAJE_COMPRA_EN_CURSO);
  return esOtroCorreo(pagina.customer_email ?? pagina.customer_details?.email, body.socioEmail)
    ? corte(409, CODIGO_PAGADO_OTRO_CORREO, MENSAJE_PAGO_DE_PANTALLA_OTRO_CORREO)
    : corte(409, 'ya-pagado', MENSAJE_PAGO_DE_CLASE_EN_CURSO);
}
