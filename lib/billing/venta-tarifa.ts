// ¿Se puede VENDER esta tarifa hoy? Se pregunta antes de abrir un pago, nunca al entregar: lo pagado se entrega siempre.
// La regla es de la base (`estado_venta_tarifa`, bonos combinados con la venta cerrada). Solo pasa 'ABIERTA': null y lo
// que se añada mañana son que no. No toca la tarifa ni cancela pagos ya abiertos.
import type { SupabaseClient } from '@supabase/supabase-js';

/** Con este código en un 409, la app quita el plan de la tienda y no ofrece reintentar. El 503 no lo lleva: ahí sí tiene sentido. */
export const CODIGO_PLAN_NO_DISPONIBLE = 'plan-no-disponible';

export async function rechazoDeVenta(
  admin: SupabaseClient, studioId: string, planId: string,
): Promise<{ status: 409; error: string; codigo: typeof CODIGO_PLAN_NO_DISPONIBLE } | { status: 503; error: string; codigo?: undefined } | null> {
  const { data, error } = await admin.rpc('estado_venta_tarifa', { p_studio_id: studioId, p_plan_id: planId });
  if (error) return { status: 503, error: 'No hemos podido comprobar ese plan. No se te ha cobrado nada: inténtalo en un momento.' };
  return data === 'ABIERTA' ? null : { status: 409, error: 'Ese plan ya no está disponible', codigo: CODIGO_PLAN_NO_DISPONIBLE };
}
