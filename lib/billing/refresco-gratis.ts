// El uso del plan gratis solo se medía cuando la propietaria abría su panel: el de un estudio que no
// entra se quedaba viejo, y de esa cifra salen el margen y su aviso. El cron horario rehace las
// caducadas, pocas por pasada. Apagado salvo REFRESCO_USO_GRATIS=on.
//
// Solo estudios con el margen YA abierto: nunca lo abre. A quien se pasó y no ha entrado no se le
// escribe ni le corre ningún plazo; le empieza, entero, cuando abre su panel.

import * as Sentry from '@sentry/nextjs';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ESTADO_GRATIS } from './plan-gratis.ts';
import { leerUsoGratis, refrescarUsoGratis } from './uso-gratis-servidor.ts';

/** Cada estudio caduca a las 12 h: con 10 por hora caben 120 estudios; por encima hay que subirlo. */
export const MEDICIONES_POR_PASADA = 10;
/** Con las que fallan incluidas: si falla todo, no se recorren todos los estudios. */
export const INTENTOS_POR_PASADA = 20;
/** Va delante de otras tareas del cron, que tiene 120 s: no puede comérselos. */
export const MS_POR_PASADA = 25_000;

export type ResumenRefresco = { apagado: true } | { medidos: number; fallidos: number; pendientes: boolean };

export async function refrescarGratisCaducados(
  admin: SupabaseClient, ahora: Date,
  deps = {
    encendido: process.env.REFRESCO_USO_GRATIS === 'on', leer: leerUsoGratis, reloj: Date.now,
    // Sin buscar vínculos nuevos: uno con la fecha antigua podría cerrar a quien no ha entrado.
    medir: (a: SupabaseClient, s: string, o: string | null, h: Date) => refrescarUsoGratis(a, s, o, h, { detectarVinculos: false }),
  },
): Promise<ResumenRefresco> {
  if (!deps.encendido) return { apagado: true };
  const { data, error } = await admin.from('studios').select('id, owner_auth_user_id')
    .eq('subscription_status', ESTADO_GRATIS)
    // Los mismos a los que el aviso del margen no escribe.
    .not('es_demo', 'is', true).is('supresion_pedida_en', null).is('suspendido_en', null)
    .order('id').limit(1000);
  if (error) throw new Error(`leer estudios gratis: ${error.message}`);
  // El plazo del PROPIO estudio, no el del grupo: el de una cuenta vinculada no puede abrirle uno.
  const { data: plazos, error: errPlazos } = await admin.from('uso_plan_gratis').select('studio_id')
    .not('excedido_desde', 'is', null).limit(1000);
  if (errPlazos) throw new Error(`leer márgenes abiertos: ${errPlazos.message}`);
  const conPlazo = new Set(((plazos ?? []) as { studio_id: string }[]).map(p => p.studio_id));
  const resumen = { medidos: 0, fallidos: 0, pendientes: false };
  const inicio = deps.reloj();
  for (const e of (data ?? []) as { id: string; owner_auth_user_id: string | null }[]) {
    if (!conPlazo.has(e.id)) continue;
    try {
      if (!(await deps.leer(admin, e.id, e.owner_auth_user_id, ahora)).caducado) continue;
      if (resumen.medidos >= MEDICIONES_POR_PASADA || resumen.medidos + resumen.fallidos >= INTENTOS_POR_PASADA
        || deps.reloj() - inicio >= MS_POR_PASADA) { resumen.pendientes = true; break; }
      // `false` también es «alguien la está midiendo o falló hace poco»: la coge otra pasada.
      if (await deps.medir(admin, e.id, e.owner_auth_user_id, ahora)) resumen.medidos++;
      else resumen.fallidos++;
    } catch (err) {
      resumen.fallidos++;
      Sentry.captureException(err, { tags: { area: 'billing' }, extra: { studioId: e.id } });
    }
  }
  return resumen;
}
