'use client';

import { useEffect, useState } from 'react';
import { portalAuthHeader } from '@/lib/student/api-publica';
import type { CoberturaReserva, EstadoCobertura } from '@/lib/student/cobertura-reserva';

/** Pasado esto se deja confirmar sin la respuesta: la reserva no puede depender de una consulta informativa. */
const TOPE_MS = 6000;

/** Pregunta al servidor cómo se paga la clase mientras la hoja está abierta. La identidad la pone la sesión. */
export function useCoberturaReserva({ activa, studioId, sesionId }: { activa: boolean; studioId: string; sesionId: string }): EstadoCobertura {
  const clave = activa ? `${studioId}|${sesionId}` : null;
  const [visto, setVisto] = useState<{ clave: string; estado: EstadoCobertura } | null>(null);

  useEffect(() => {
    if (!clave) return;
    const corte = new AbortController();
    const reloj = setTimeout(() => corte.abort(), TOPE_MS);
    let vivo = true;
    (async () => {
      let estado: EstadoCobertura = { fase: 'sin-comprobar' };
      try {
        const res = await fetch('/api/public/cobertura-reserva', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(await portalAuthHeader()) },
          body: JSON.stringify({ studioId, sesionId }),
          signal: corte.signal,
        });
        const c = res.ok ? await res.json() as CoberturaReserva : null;
        if (c && typeof c.puede === 'boolean') estado = { fase: 'lista', cobertura: c };
      } catch { /* Sin red o tarde: «se comprobará al confirmar». */ }
      if (vivo) setVisto({ clave, estado });
    })();
    return () => { vivo = false; clearTimeout(reloj); corte.abort(); setVisto(null); };
  }, [clave, studioId, sesionId]);

  if (!clave) return { fase: 'no-procede' };
  return visto?.clave === clave ? visto.estado : { fase: 'comprobando' };
}
