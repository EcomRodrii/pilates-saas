'use client';

// Los avisos del equipo en Tentare Manager: los mismos que la campana del panel (`/api/notifications`, ámbito
// `staff`, siempre acotados a quien ha entrado). A diferencia de `lib/notifications/client.ts`, aquí un fallo se
// dice: «no hemos podido cargar» no es «no tienes avisos». Llevan nombres de clientas: nada se guarda en el dispositivo.

import { comprobar, llamar } from '@/lib/gestion/cliente';
import type { NotifItem } from '@/lib/notifications/client';

export async function leerAvisos(): Promise<NotifItem[]> {
  const res = await llamar('/api/notifications?ambito=staff');
  comprobar(res, 'avisos');
  const d = await res.json().catch(() => null) as { items?: NotifItem[] } | null;
  return Array.isArray(d?.items) ? d.items : [];
}

/** Marca uno como leído; sin `id`, todos. `true` solo si el servidor lo ha guardado. */
export async function marcarLeido(id?: string): Promise<boolean> {
  try {
    const cuerpo = id ? { action: 'read', id, ambito: 'staff' } : { action: 'read-all', ambito: 'staff' };
    return (await llamar('/api/notifications', { method: 'PATCH', body: JSON.stringify(cuerpo) })).ok;
  } catch {
    return false;
  }
}
