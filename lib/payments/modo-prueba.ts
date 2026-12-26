import { modoDeClave } from "../billing/modo-stripe.ts";

/**
 * Los cobros todavía no saben usar las claves de prueba. Mientras sea `false` el modo NO se puede activar: un aviso de
 * «no se cobra de verdad» con un solo camino que aún cobre de verdad sería peor que no tener el modo.
 * Se pasa a `true` cuando cada ruta que crea un cobro respete el modo, con su test.
 */
export const COBROS_RESPETAN_MODO_PRUEBA = false;

export interface ClavesPrueba {
  secreta: string;
  publicable: string;
  webhook: string;
}

/** Las tres claves de prueba, o `null` si falta alguna o alguna no es de prueba. Nunca cae en las reales. */
export function clavesPrueba(
  env: Partial<Record<string, string>> = process.env,
): ClavesPrueba | null {
  const secreta = env.STRIPE_PAYMENTS_SANDBOX_SECRET_KEY;
  const publicable = env.STRIPE_PAYMENTS_SANDBOX_PUBLISHABLE_KEY;
  const webhook = env.STRIPE_PAYMENTS_SANDBOX_WEBHOOK_SECRET;
  if (modoDeClave(secreta) !== "test" || secreta === env.STRIPE_SECRET_KEY) return null;
  if (!publicable?.startsWith("pk_test_") || !webhook?.startsWith("whsec_")) return null;
  return { secreta: secreta!, publicable, webhook };
}

/** Por qué no se puede activar, en palabras para el estudio. `null`: se puede. */
export function motivoParaNoActivar(
  claves: ClavesPrueba | null,
  cobrosListos: boolean = COBROS_RESPETAN_MODO_PRUEBA,
): string | null {
  if (!cobrosListos) return "Todavía no se puede activar: estamos preparando los cobros de prueba.";
  if (!claves) return "Todavía no se puede activar: faltan las claves de prueba de Stripe.";
  return null;
}

/**
 * Lo que responden las rutas de cobro real: `null` si pueden seguir. Si no se puede leer el modo, tampoco siguen.
 * Las devoluciones y los webhooks NO pasan por aquí: anotan o devuelven dinero que ya se movió.
 */
export async function bloqueoPorModoPrueba(
  admin: import("@supabase/supabase-js").SupabaseClient,
  studioId: string | null | undefined,
): Promise<string | null> {
  if (!studioId) return null;
  const { data, error } = await admin.from("studios").select("pagos_modo_prueba").eq("id", studioId).maybeSingle();
  if (error) return "No se ha podido comprobar el estado de los pagos. Inténtalo otra vez en un momento.";
  return data?.pagos_modo_prueba ? "Este estudio está probando sus pagos y ahora no admite cobros. Inténtalo más tarde." : null;
}
