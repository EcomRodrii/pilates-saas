// Lo que hace quien MANDA trabajo: decide si el estudio va por la cola, lo guarda y despierta. A Inngest solo
// llega el despertador, sin datos.
import * as Sentry from '@sentry/nextjs';
import { inngest } from '@/lib/inngest/client';
import { estaProtegido, hayProtegidos, ticks, vaPorCola, type ModoCola } from './cola';
import { almacenSupabase } from './supabase';
import { hoyEnEstudio } from '@/lib/utils';

export const COLA_DECISION_ANALIZAR = 'decision-analizar';
export const COLA_DECISION_EJECUTAR = 'decision-ejecutar';
export const COLA_DECISION_MEDIR = 'decision-medir';
export const COLA_SUSTITUCION = 'sustitucion-escalar';

export function porCola(modo: ModoCola, studioId: string): boolean {
  return vaPorCola(modo, studioId, hoyEnEstudio(new Date()));
}

/**
 * Una ejecución de Inngest (no de la cola) de un estudio protegido: no debe hacer nada más. Se mira en CADA
 * invocación, fuera de cualquier paso, así que alcanza también a las que estaban dormidas.
 */
export function retirado(ctx: unknown, studioId: string): boolean {
  return !(ctx as { enCola?: boolean }).enCola && hayProtegidos() && estaProtegido(studioId, hoyEnEstudio(new Date()));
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

/**
 * Los que un reparto memorizado traía y ya van por la cola: se guardan en un paso propio, porque los pasos de encolado
 * de esa ejecución pueden estar memorizados sin ellos.
 */
export async function encolarTardios(
  step: { run: (id: string, fn: () => Promise<null>) => Promise<unknown>; sendEvent: (id: string, eventos: ReturnType<typeof ticks>) => Promise<unknown> },
  encolar: () => Promise<unknown>,
): Promise<void> {
  await step.run('encolar-tardios', async () => {
    try {
      await encolar();
      return null;
    } catch (e) {
      Sentry.captureException(e, { tags: { area: 'cola' } });
      throw new Error('cola_no_disponible');
    }
  });
  await step.sendEvent('despertar-cola-tardios', ticks(1));
}
