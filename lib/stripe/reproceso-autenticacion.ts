import { secretoValido } from '../salud/secreto.ts';

/** Vercel envía CRON_SECRET; la tarea solo corre si coincide con el secreto de Supabase. */
export function cronStripeConnectAutorizado(
  authorization: string | null,
  supabaseCronSecret: string,
  vercelCronSecret: string,
): boolean {
  if (!supabaseCronSecret || !vercelCronSecret) return false;
  return secretoValido(authorization, supabaseCronSecret)
    && secretoValido(authorization, vercelCronSecret);
}
