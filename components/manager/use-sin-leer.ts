'use client';

import { useCallback } from 'react';
import { ErrorGestion, llamar } from '@/lib/gestion/cliente';
import { useLectura } from '@/lib/gestion/use-lectura';
import { useManager } from './contexto';

/** Conversaciones con algo sin leer para el equipo: en el móvil es el único aviso de que alguien ha escrito. */
export function useSinLeer(): number {
  const { sesion, alCaducar } = useManager();
  const { equipo } = sesion.capacidades;
  const cargar = useCallback(async () => {
    if (!equipo) return 0;
    const res = await llamar('/api/mensajeria/conversaciones');
    if (res.status === 401) throw new ErrorGestion('sin-sesion');
    if (!res.ok) throw new ErrorGestion('servidor');
    const d = await res.json() as { conversaciones?: Array<{ sin_leer?: boolean }> };
    return (d.conversaciones ?? []).filter((c) => c.sin_leer).length;
  }, [equipo]);
  return useLectura({ sesion, que: 'sin-leer', cargar, alCaducar }).datos ?? 0;
}
