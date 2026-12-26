import { paymentsActivo } from "./estudios.ts";
import { modoDeClave } from "../billing/modo-stripe.ts";

/**
 * Todos los caminos que cobran a una alumna respetan el modo (lo vigila `modo-prueba-rutas.test.ts`). Si se añade uno
 * que no pueda hacerlo, vuelve a `false`: un «no se cobra de verdad» con un camino que sí cobra es peor que no tenerlo.
 */
export const COBROS_RESPETAN_MODO_PRUEBA = true;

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
  conPayments: (id: string) => boolean = paymentsActivo,
): Promise<string | null> {
  // Fuera de Payments no hay modo: a esos estudios ni se les pregunta, y sacar uno de la lista le devuelve sus cobros.
  if (!studioId || !conPayments(studioId)) return null;
  const { data, error } = await admin.from("studios").select("pagos_modo_prueba").eq("id", studioId).maybeSingle();
  // 42703: la columna todavía no existe (código desplegado antes que la migración). Sin columna no hay modo activado,
  // así que no se para el cobro de ningún estudio.
  if (error?.code === "42703") return null;
  if (error) return "No se ha podido comprobar el estado de los pagos. Inténtalo otra vez en un momento.";
  return data?.pagos_modo_prueba ? "Este estudio está probando sus pagos y ahora no admite cobros. Inténtalo más tarde." : null;
}

const GRACIA_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * ¿Hay que parar el plazo de los pagos por confirmar? Con el modo activo no puede pagar, y al apagarlo tiene el plazo
 * entero otra vez. Sin poder saberlo, no se da nada por impagado hoy.
 */
export async function plazoParadoPorPrueba(
  admin: import("@supabase/supabase-js").SupabaseClient,
  studioId: string,
  ahoraISO: string,
  conPayments: (id: string) => boolean = paymentsActivo,
): Promise<boolean> {
  if (!conPayments(studioId)) return false;
  const { data, error } = await admin.from("studios").select("pagos_modo_prueba, pagos_modo_prueba_cambiado_en").eq("id", studioId).maybeSingle();
  if (error) return error.code !== "42703";
  if (data?.pagos_modo_prueba) return true;
  const cambiado = data?.pagos_modo_prueba_cambiado_en;
  return !!cambiado && Date.parse(ahoraISO) - Date.parse(cambiado) < GRACIA_MS;
}
