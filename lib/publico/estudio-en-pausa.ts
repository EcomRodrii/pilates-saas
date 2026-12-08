// Estudios en pausa por abandono (migr 20261208130000): la regla vive en `estudios_en_pausa()`; aquí
// solo se pregunta. Si no se puede preguntar, nadie está en pausa: un fallo nuestro no cierra estudios.
import * as Sentry from '@sentry/nextjs';
import type { SupabaseClient } from '@supabase/supabase-js';

export const MENSAJE_ESTUDIO_EN_PAUSA = 'Este estudio no está aceptando reservas ahora mismo. Contacta con ellos.';

export interface FilaPausa { studio_id: string; ultima_actividad: string; dias: number; en_pausa: boolean }

/** Con 21 días o más sin que entre nadie del equipo; `en_pausa` los que ya no aceptan reservas. */
export async function estudiosSinUso(admin: Pick<SupabaseClient, 'rpc'>, studioId?: string): Promise<FilaPausa[]> {
  try {
    const { data, error } = await admin.rpc('estudios_en_pausa', studioId ? { p_studio_id: studioId } : {});
    if (error) throw new Error(error.message);
    return (data ?? []) as FilaPausa[];
  } catch (e) {
    Sentry.captureException(e, { tags: { area: 'estudio-en-pausa' } });
    return [];
  }
}

export async function estudiosEnPausa(admin: Pick<SupabaseClient, 'rpc'>, studioId?: string): Promise<Set<string>> {
  return new Set((await estudiosSinUso(admin, studioId)).filter((f) => f.en_pausa).map((f) => f.studio_id));
}
