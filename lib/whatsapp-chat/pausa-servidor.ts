import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
import { PAUSA_HASTA_REANUDAR, refsDeEco, type EcoMensaje } from './pausa.ts';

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

/** Calla al bot en ese chat hasta que alguien del estudio lo reanude en el panel. */
export async function pausar(admin: SupabaseClient, studioId: string, refs: string[]): Promise<void> {
  if (!refs.length) return;
  const ahora = new Date().toISOString();
  const { error } = await admin.from(TABLA).upsert(
    refs.map((ref) => ({ studio_id: studioId, contacto_ref: ref, humano_hasta: PAUSA_HASTA_REANUDAR, actualizada_en: ahora })),
    { onConflict: 'studio_id,contacto_ref' },
  );
  if (error) throw new Error(`whatsapp: pausa: ${error.message}`);
}

/** El estudio contestó desde su móvil (coexistencia): esos chats pasan a una persona. */
export async function pausarPorEcos(admin: SupabaseClient, studioId: string, ecos: EcoMensaje[]): Promise<void> {
  await pausar(admin, studioId, [...new Set(ecos.flatMap(refsDeEco))]);
}
