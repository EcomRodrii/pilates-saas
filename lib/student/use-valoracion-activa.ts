'use client';

import { useCallback } from 'react';
import { useAsync } from '@/lib/student/useAsync';
import { getValoracion } from '@/lib/student/valoracion';

/** Sin activar en el estudio no hay entrada a «Valoración inicial»: llevaría a una pantalla vacía. */
export function useValoracionActiva(studioId: string): boolean {
  const cargar = useCallback(() => getValoracion(studioId), [studioId]);
  return useAsync(cargar, () => false).data?.activa === true;
}
