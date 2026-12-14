'use client';

import { portalAuthHeader } from '@/lib/student/api-publica';
import type { Objetivo, Periodo } from '@/lib/student/objetivos-reglas';

export type { Objetivo, Periodo };

const RUTA = '/api/public/objetivos';

/** `null` = no se pudo leer: no se pinta nada. */
export async function getObjetivos(studioId: string): Promise<Objetivo[] | null> {
  try {
    const res = await fetch(`${RUTA}?studioId=${encodeURIComponent(studioId)}`, { headers: await portalAuthHeader() });
    return res.ok ? ((await res.json()) as { objetivos: Objetivo[] }).objetivos : null;
  } catch {
    return null;
  }
}

async function enviar(cuerpo: Record<string, unknown>): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await fetch(RUTA, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(await portalAuthHeader()) }, body: JSON.stringify(cuerpo) });
    if (res.ok) return { ok: true };
    const d = (await res.json().catch(() => null)) as { error?: string } | null;
    return { ok: false, error: d?.error ?? 'No se ha podido guardar.' };
  } catch {
    return { ok: false, error: 'Sin conexión. Inténtalo de nuevo.' };
  }
}

export const crearObjetivo = (studioId: string, periodo: Periodo, meta: number) => enviar({ studioId, accion: 'crear', periodo, meta });
export const pausarObjetivo = (studioId: string, hueco: number, pausado: boolean) => enviar({ studioId, accion: 'pausar', hueco, pausado });
export const quitarObjetivo = (studioId: string, hueco: number) => enviar({ studioId, accion: 'quitar', hueco });
