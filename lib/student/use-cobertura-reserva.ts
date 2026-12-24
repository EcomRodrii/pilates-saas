'use client';

import { useCallback } from 'react';
import { portalAuthHeader } from '@/lib/student/api-publica';
import type { CoberturaReserva } from '@/lib/student/cobertura-reserva';
import { useCoberturaConsultada } from '@/lib/reservar/use-cobertura-consultada';

/** Pregunta al servidor cómo se paga la clase mientras la hoja está abierta. La identidad la pone la sesión. */
export function useCoberturaReserva({ activa, studioId, sesionId }: { activa: boolean; studioId: string; sesionId: string }) {
  const consultar = useCallback(async (id: string, signal: AbortSignal) => {
    const res = await fetch('/api/public/cobertura-reserva', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await portalAuthHeader()) },
      body: JSON.stringify({ studioId, sesionId: id }),
      signal,
    });
    const c = res.ok ? await res.json() as CoberturaReserva : null;
    return c && typeof c.puede === 'boolean' ? c : null;
  }, [studioId]);
  return useCoberturaConsultada(activa ? consultar : null, sesionId);
}
