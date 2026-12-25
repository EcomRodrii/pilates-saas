// La oferta de fin de año (fundador, 24-dic-2026): 15 % de por vida para estudios nuevos, hasta el día de Reyes incluido.
// El 7 de enero a las 00:00 se acaba sola, sin desplegar: la franja de la web desaparece y se deja de repartir.
// Quien abrió su cuenta DURANTE la oferta la conserva para cuando empiece a pagar (fundador, 24-dic-2026): el botón
// de la web es «Empezar gratis», y sin esto quien hiciera caso al anuncio y entrase gratis se quedaría sin el descuento.
//
// Es un cupón de Stripe (el mismo `porcentaje` de abajo, `duration: forever`, limitado a los productos de los tres planes) cuyo id va en
// `STRIPE_CUPON_FIN_DE_ANO`. Sin esa variable la oferta NO existe: ni se anuncia en la web ni se aplica al pagar. Así no se
// puede prometer un descuento que luego no salga. ⚠️ Por eso NO se quita la variable ni el cupón al acabar el plazo.
//
// Se decide SIEMPRE en el servidor, al crear el Checkout (app/api/billing/checkout). La pantalla solo lo enseña.
//   · «Nuevo» = ningún estudio de esa propietaria ha tenido nunca una suscripción de pago. `subscription_id` se conserva
//     tras una baja, así que quien cancela y vuelve no es nuevo.
//   · Abrir la cuenta = dar de alta el PRIMER estudio: otro estudio de una propietaria de antes no guarda nada. Se mira en
//     `studios.creado_en`, que solo escribe el servidor (trg_studios_creado_en_solo_servidor).
//   · Una sola rebaja por contratación: con la oferta no se canjea la recompensa de Review Boost ni se admite un código.
//   · Se conserva entre Founding Studio y Estudio y de mensual a anual (es la misma suscripción). Se pierde al cancelar y
//     volver, y al pasar a Cadena, que es OTRA suscripción: se dice en las condiciones y en el aviso de pasar a Cadena.
import type { SupabaseClient } from '@supabase/supabase-js';
import { eurosExactos } from './intervalo-ui.ts';

export const OFERTA_FIN_DE_ANO = {
  id: 'fin-de-ano-2026',
  nombre: 'Regalo de Reyes',
  /** Tiene que ser el del cupón: Stripe cobra por el suyo y las pantallas enseñan este. */
  porcentaje: 15,
  /** Desde cuándo cuenta abrir la cuenta. */
  desdeMs: Date.parse('2026-12-24T00:00:00+01:00'),
  desde: '24 de diciembre',
  /** Primer instante en que ya NO vale: el 7 de enero a las 00:00 de la península (Reyes entra entero). */
  finMs: Date.parse('2027-01-07T00:00:00+01:00'),
  /** El último día, como se dice en la web. Van con `desdeMs` y `finMs`: hay un test que los ata. */
  hasta: '6 de enero',
} as const;

/** Lo que se lee ANTES de pagar. Si cambia una regla de arriba, cambia aquí. */
export const CONDICIONES_OFERTA =
  `Para quien contrata un plan de Tentare por primera vez, hasta el ${OFERTA_FIN_DE_ANO.hasta} de 2027 incluido (hora peninsular). `
  + `Si abres tu cuenta entre el ${OFERTA_FIN_DE_ANO.desde} de 2026 y ese día, lo conservas para cuando empieces a pagar, aunque sea después. `
  + `El ${OFERTA_FIN_DE_ANO.porcentaje} % se descuenta del precio de tu plan, mensual o anual, mientras mantengas la suscripción. `
  + 'No incluye los complementos ni se suma a otros descuentos. Si cancelas y vuelves más adelante, o si pasas después al plan '
  + 'Cadena, se aplica el precio normal.';

/** Se ha pulsado pagar con el precio rebajado en pantalla y el servidor ya no lo aplica. */
export const MENSAJE_OFERTA_ACABADA = `El ${OFERTA_FIN_DE_ANO.porcentaje} % de por vida ya no está disponible para tu estudio. No se ha cobrado nada: ahora ves el precio normal.`;

/** El cupón si la oferta está configurada y sigue en plazo; si no, `null`. Es lo que decide si se ANUNCIA. */
export function cuponOferta(cupon: string | undefined, ahora: Date = new Date()): string | null {
  const id = cupon?.trim();
  return id && ahora.getTime() < OFERTA_FIN_DE_ANO.finMs ? id : null;
}

/** `creado_en` es cuando acaba el alta: quien se registra el 6 por la noche y confirma el correo el 7 llega a tiempo. */
const MARGEN_ALTA_MS = 24 * 60 * 60 * 1000;

/** El estudio se dio de alta mientras duraba la oferta. Sin fecha legible, no. */
function altaDuranteLaOferta(creadoEn: string | null): boolean {
  const alta = creadoEn ? Date.parse(creadoEn) : NaN;
  return alta >= OFERTA_FIN_DE_ANO.desdeMs && alta < OFERTA_FIN_DE_ANO.finMs + MARGEN_ALTA_MS;
}

/** Lo que paga quien tiene la oferta. En céntimos enteros, como redondea Stripe. */
export function precioConOferta(euros: number): number {
  return Math.round(euros * (100 - OFERTA_FIN_DE_ANO.porcentaje)) / 100;
}

/** «67,15» o «68»: con céntimos solo si los hay. */
export function eurosConOferta(euros: number): string {
  return eurosExactos(precioConOferta(euros));
}

/**
 * El cupón que le toca a este estudio, o `null`. LANZA si no se puede leer: al pagar, seguir sin saberlo sería cobrar el
 * precio entero a quien se le ha prometido el descuento.
 */
export async function ofertaDelEstudio(
  admin: Pick<SupabaseClient, 'from'>,
  estudio: { subscription_id: string | null; owner_auth_user_id: string | null; creado_en: string | null },
  cupon: string | undefined,
  ahora: Date = new Date(),
): Promise<string | null> {
  const enPlazo = cuponOferta(cupon, ahora);
  const vigente = enPlazo ?? (altaDuranteLaOferta(estudio.creado_en) ? cupon?.trim() || null : null);
  if (!vigente || estudio.subscription_id || !estudio.owner_auth_user_id) return null;
  const suyos = (tabla: 'studios' | 'cadenas') => admin.from(tabla).select('id').eq('owner_auth_user_id', estudio.owner_auth_user_id as string);
  // Cualquiera que aparezca la descarta: ya ha pagado antes o, fuera de plazo, su cuenta es anterior a la oferta.
  const lecturas = await Promise.all([
    suyos('studios').not('subscription_id', 'is', null).limit(1),
    suyos('cadenas').not('subscription_id', 'is', null).limit(1),
    ...(enPlazo ? [] : [suyos('studios').lt('creado_en', new Date(OFERTA_FIN_DE_ANO.desdeMs).toISOString()).limit(1)]),
  ]);
  const error = lecturas.find((l) => l.error)?.error;
  if (error) throw new Error(`leer si le toca la oferta: ${error.message}`);
  return lecturas.some((l) => l.data?.length) ? null : vigente;
}
