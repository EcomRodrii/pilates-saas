import 'server-only';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
import { PAUSA_HASTA_REANUDAR, refsDeEco, type EcoMensaje } from './pausa.ts';
import { CUPO_META, estadoContador } from './contador.ts';
import { entregadosDelMes } from './contador-servidor.ts';

const TABLA = 'whatsapp_conversaciones';

/** ¿Atiende una persona? Si no se puede saber, se CALLA: hablar encima de quien atiende es peor que no contestar. */
export async function enPausa(admin: SupabaseClient, studioId: string, refs: string[]): Promise<boolean> {
  const { data, error } = await admin.from(TABLA).select('humano_hasta')
    .eq('studio_id', studioId).in('contacto_ref', refs).gt('humano_hasta', new Date().toISOString()).limit(1);
  if (error) {
    Sentry.captureMessage('[whatsapp] no se pudo leer la pausa: no se contesta', { level: 'error', extra: { error: error.message } });
    return true;
  }
  return !!data?.length;
}

/** Calla al bot en ese chat (una persona, con sus referencias) hasta que alguien del estudio lo reanude en el panel. */
export async function pausar(admin: SupabaseClient, studioId: string, refs: string[]): Promise<void> {
  if (!refs.length) return;
  const { data, error: errorLeer } = await admin.from(TABLA).select('grupo').eq('studio_id', studioId).in('contacto_ref', refs).limit(1);
  if (errorLeer) throw new Error(`whatsapp: pausa: ${errorLeer.message}`);
  const grupo = (data?.[0]?.grupo as string | undefined) ?? randomUUID();
  const ahora = new Date().toISOString();
  const { error } = await admin.from(TABLA).upsert(
    refs.map((ref) => ({ studio_id: studioId, contacto_ref: ref, grupo, humano_hasta: PAUSA_HASTA_REANUDAR, actualizada_en: ahora })),
    { onConflict: 'studio_id,contacto_ref' },
  );
  if (error) throw new Error(`whatsapp: pausa: ${error.message}`);
}

/** El estudio contestó desde su móvil (coexistencia): esos chats pasan a una persona. */
export async function pausarPorEcos(admin: SupabaseClient, studioId: string, ecos: EcoMensaje[]): Promise<void> {
  for (const eco of ecos) await pausar(admin, studioId, refsDeEco(eco));
}

/**
 * La puerta de toda respuesta AUTOMÁTICA: no se contesta en un chat que atiende una persona ni con el cupo del mes gastado
 * (ahí el chat pasa a una persona y sale en el panel). Ante cualquier duda, silencio. Nunca lanza.
 * `alAgotarse`: una despedida al pasar el chat a una persona por el cupo, solo mientras Meta aún regale mensajes.
 */
export async function puedeContestar(
  admin: SupabaseClient, studioId: string, refs: string[], numeroId: string, tope: number,
  alAgotarse?: () => Promise<void>,
): Promise<boolean> {
  try {
    if (await enPausa(admin, studioId, refs)) return false;
    const usados = await entregadosDelMes(admin, studioId, numeroId);
    if (!estadoContador(usados, tope).agotado) return true;
    await pausar(admin, studioId, refs);
    // Con tope 0 el estudio no quiere respuestas automáticas: tampoco esta.
    if (tope > 0 && usados < CUPO_META) await alAgotarse?.();
  } catch (e) {
    Sentry.captureException(e, { tags: { area: 'whatsapp', paso: 'puede-contestar' } });
  }
  return false;
}
