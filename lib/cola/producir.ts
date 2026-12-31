// Lo que hace quien MANDA trabajo: decide si el estudio va por la cola, lo guarda y despierta. A Inngest solo
// llega el despertador, sin datos.
import * as Sentry from '@sentry/nextjs';
import { inngest } from '@/lib/inngest/client';
import { enColaElEstudio, ticks, type ModoCola } from './cola';
import { almacenSupabase } from './supabase';
import { hoyEnEstudio } from '@/lib/utils';

export const COLA_DECISION_ANALIZAR = 'decision-analizar';
export const COLA_DECISION_EJECUTAR = 'decision-ejecutar';
export const COLA_DECISION_MEDIR = 'decision-medir';
export const COLA_SUSTITUCION = 'sustitucion-escalar';

export function porCola(modo: ModoCola, studioId: string): boolean {
  return modo === 'on' && enColaElEstudio(studioId, hoyEnEstudio(new Date()));
}

/** Lanza si no se ha podido GUARDAR. El despertador que falla no deshace nada: lo recoge el cron de la cola. */
export async function encolarYDespertar(
  admin: unknown, tipo: string, tareas: { clave: string; carga: Record<string, unknown> & { studioId: string } }[],
): Promise<void> {
  const almacen = almacenSupabase(admin);
  for (const t of tareas) await almacen.encolar(tipo, t.clave, t.carga);
  if (!tareas.length) return;
  try {
    await inngest.send(ticks(1));
  } catch (e) {
    Sentry.captureException(e, { tags: { area: 'cola', tipo } });
  }
}
