'use client';

// La firma de acuerdos del estudio desde la app de la alumna. Delgado a propósito: pide y envía; las reglas
// viven en `lib/firma-acuerdos.ts` y las decide el servidor (`/api/public/firma-acuerdos`).

import { portalAuthHeader } from '@/lib/student/api-publica';
import type { Trazo } from '@/lib/firma-acuerdos';

export interface EstadoFirmaRemoto {
  activa: boolean;
  modo: 'cada_vez' | 'una_vez';
  texto: string | null;
  hash: string | null;
  necesita: boolean;
  /** Qué documento toca firmar; `null` = los acuerdos de siempre del estudio. */
  plantillaId?: string | null;
  nombre?: string | null;
  /** Cuántos documentos obligatorios faltan (incluido este). */
  pendientes?: number;
}

/** `null` = no se ha podido saber (red, servidor). */
export async function getEstadoFirma(studioId: string, sesionId: string | null): Promise<EstadoFirmaRemoto | null> {
  try {
    const q = new URLSearchParams({ studioId });
    if (sesionId) q.set('sesionId', sesionId);
    const res = await fetch(`/api/public/firma-acuerdos?${q}`, { headers: { ...(await portalAuthHeader()) }, cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as EstadoFirmaRemoto;
  } catch {
    return null;
  }
}

/** `estado` = lo que queda por firmar tras esta firma (lo devuelve el servidor en la misma respuesta). */
export type ResultadoFirmar = { ok: true; estado: EstadoFirmaRemoto | null } | { ok: false; error: string; textoCambiado?: boolean };

export async function enviarFirma(studioId: string, sesionId: string | null, hash: string, trazo: Trazo, plantillaId: string | null = null): Promise<ResultadoFirmar> {
  try {
    const res = await fetch('/api/public/firma-acuerdos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await portalAuthHeader()) },
      body: JSON.stringify({ studioId, sesionId, hash, trazo, plantillaId }),
    });
    const d = (await res.json().catch(() => null)) as (Partial<EstadoFirmaRemoto> & { error?: string }) | null;
    // ⚠️ Se mira `res.ok`: anunciar «firmado» con el servidor diciendo que no sería una prueba falsa.
    if (!res.ok) return { ok: false, error: d?.error ?? 'No hemos podido registrar tu firma. Inténtalo de nuevo.', textoCambiado: res.status === 409 };
    return { ok: true, estado: d && typeof d.necesita === 'boolean' ? (d as EstadoFirmaRemoto) : null };
  } catch {
    return { ok: false, error: 'No hemos podido firmar. Comprueba tu conexión.' };
  }
}

// ── El servidor dijo «falta la firma» al reservar ────────────────────────────
const EVENTO = 'tentare:falta-firma';

export function avisarFaltaFirma(sesionId: string | null): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(EVENTO, { detail: { sesionId } }));
}

export function alFaltarFirma(fn: (sesionId: string | null) => void): () => void {
  const h = (e: Event) => fn(((e as CustomEvent).detail?.sesionId as string | null | undefined) ?? null);
  window.addEventListener(EVENTO, h);
  return () => window.removeEventListener(EVENTO, h);
}
