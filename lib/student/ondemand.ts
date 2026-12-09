'use client';

import { portalAuthHeader } from '@/lib/student/api-publica';
import type { CatalogoApp } from '@/lib/ondemand/catalogo';

// Las clases online contra `/api/public/ondemand` (el servidor ya reparte solo lo que le toca a la alumna). Aquí solo se
// traduce: no se filtra nada y no hay botón para desbloquear lo que no ve.
export type { CatalogoApp, ColeccionApp, VideoApp, DirectoApp } from '@/lib/ondemand/catalogo';

export type RespuestaOnDemand = ({ activo: true } & CatalogoApp) | { activo: false };

export async function getOnDemand(slug: string): Promise<RespuestaOnDemand> {
  const res = await fetch('/api/public/ondemand', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(await portalAuthHeader()) }, body: JSON.stringify({ slug }),
  });
  if (!res.ok) throw new Error('ondemand');
  return (await res.json()) as RespuestaOnDemand;
}

/** Por dónde va, si la ha visto y si la guarda. Un fallo no se anuncia: es lo que ya se ha visto, no un cobro. */
export async function guardarProgreso(slug: string, videoId: string, cambio: { segundos?: number; visto?: boolean; favorito?: boolean }): Promise<boolean> {
  try {
    const res = await fetch('/api/public/ondemand/progreso', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(await portalAuthHeader()) }, body: JSON.stringify({ slug, videoId, ...cambio }),
      keepalive: true,
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function minutosLegibles(m: number | null): string {
  if (!m) return '';
  return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
}

export const miniaturaDe = (youtubeId: string) => `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`;
