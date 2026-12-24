// El uso del plan gratis solo se medía cuando la propietaria abría su panel: el de un estudio que no
// entra se quedaba viejo, y de esa cifra salen el margen y su aviso. El cron horario rehace las
// caducadas, pocas por pasada. Apagado salvo REFRESCO_USO_GRATIS=on: encenderlo puede hacer que
// empiece el margen (y su correo) a quien ya se pasó sin abrir el panel.

import * as Sentry from '@sentry/nextjs';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ESTADO_GRATIS } from './plan-gratis.ts';
import { leerUsoGratis, refrescarUsoGratis } from './uso-gratis-servidor.ts';

/** Cada estudio caduca a las 12 h: con 10 por hora caben 240 al día. */
export const MEDICIONES_POR_PASADA = 10;

export type ResumenRefresco = { apagado: true } | { medidos: number; fallidos: number; pendientes: boolean };

export async function refrescarGratisCaducados(
  admin: SupabaseClient, ahora: Date,
  deps = { encendido: process.env.REFRESCO_USO_GRATIS === 'on', leer: leerUsoGratis, medir: refrescarUsoGratis },
): Promise<ResumenRefresco> {
  if (!deps.encendido) return { apagado: true };
  const { data, error } = await admin.from('studios').select('id, owner_auth_user_id')
    .eq('subscription_status', ESTADO_GRATIS).order('id').limit(1000);
  if (error) throw new Error(`leer estudios gratis: ${error.message}`);
  const resumen = { medidos: 0, fallidos: 0, pendientes: false };
  // Las más atrasadas no van primero a propósito: la que se mide deja de estar caducada y la
  // siguiente pasada llega a las demás.
  for (const e of (data ?? []) as { id: string; owner_auth_user_id: string | null }[]) {
    try {
      if (!(await deps.leer(admin, e.id, e.owner_auth_user_id, ahora)).caducado) continue;
      if (resumen.medidos >= MEDICIONES_POR_PASADA) { resumen.pendientes = true; break; }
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
