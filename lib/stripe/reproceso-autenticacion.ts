import { secretoValido } from '../salud/secreto.ts';

/** Vercel Cron autentica con el secreto propio de Vercel. */
export function vercelCronStripeConnectAutorizado(
  authorization: string | null,
  vercelCronSecret: string,
): boolean {
  return Boolean(vercelCronSecret) && secretoValido(authorization, vercelCronSecret);
}

/** Los disparadores internos conservan el secreto compartido de Supabase. */
export function supabaseCronStripeConnectAutorizado(
  authorization: string | null,
  supabaseCronSecret: string,
): boolean {
  return Boolean(supabaseCronSecret) && secretoValido(authorization, supabaseCronSecret);
}
