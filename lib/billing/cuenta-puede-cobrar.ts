import type Stripe from 'stripe';

export type EstadoCobroCuenta = 'PUEDE' | 'NO_PUEDE' | 'SIN_RESPUESTA';

/**
 * Stripe contesta, y dice que no tenemos acceso a esa cuenta (403): el estudio lo retiró y no nos enteramos, o nuestra
 * clave no es la buena. No es un corte: no se pasa solo. Lo comparten el cobro diario y lo que promete la pantalla.
 */
export const stripeNiegaElAcceso = (e: unknown): boolean => (e as { statusCode?: number } | null)?.statusCode === 403;

// Que el estudio tenga `stripe_account_id` no quiere decir que cobre: con el
// onboarding de Stripe a medias (identidad o banco sin verificar) la cuenta
// existe y `charges_enabled` sigue en false. Único sitio que lo decide; quien
// llama elige qué hacer si Stripe no contesta (el cobro no se intenta; la
// apertura lo enseña como «sin comprobar», nunca como hecho). `siFalla` recibe el
// error, para quien necesite distinguir un corte de que Stripe nos niegue el acceso.
export async function estadoCobroCuenta(
  stripe: Stripe, stripeAccount: string, opciones: { timeoutMs?: number; siFalla?: (e: unknown) => void } = {},
): Promise<EstadoCobroCuenta> {
  // El timeout va también a la petición: sin él, la llamada seguiría viva en
  // segundo plano hasta el timeout del SDK aunque aquí ya no se espere.
  const lectura = stripe.accounts.retrieve(stripeAccount, undefined, opciones.timeoutMs ? { timeout: opciones.timeoutMs } : undefined)
    .then(c => (c.charges_enabled ? 'PUEDE' : 'NO_PUEDE') as EstadoCobroCuenta)
    .catch((e: unknown) => { opciones.siFalla?.(e); return 'SIN_RESPUESTA' as const; });
  if (!opciones.timeoutMs) return lectura;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tope = new Promise<EstadoCobroCuenta>(r => { timer = setTimeout(() => r('SIN_RESPUESTA'), opciones.timeoutMs); });
  try {
    return await Promise.race([lectura, tope]);
  } finally {
    clearTimeout(timer);
  }
}
