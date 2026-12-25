'use client';

import { portalAuthHeader } from '@/lib/student/api-publica';
import type { EstadoFichaje } from '@/lib/fichaje/fichaje-servidor';
import { leerRespuestaFichaje, type RespuestaFichaje } from '@/lib/student/fichaje-respuesta';

// Adaptador del fichaje de la instructora. Delgado, como `datos-instructora.ts`:
// pide y devuelve; lo que decide vive en `/api/portal/instructora/fichaje`.

export type { EstadoFichaje, RespuestaFichaje };
export type AccionFichaje = 'estado' | 'entrada' | 'salida';

export async function fichar(slug: string, accion: AccionFichaje): Promise<RespuestaFichaje> {
  const res = await fetch('/api/portal/instructora/fichaje', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(await portalAuthHeader()) },
    body: JSON.stringify({ slug, accion }),
  });
  if (!res.ok) throw new Error(`instructora/fichaje ${res.status}`);
  return leerRespuestaFichaje(await res.json());
}
