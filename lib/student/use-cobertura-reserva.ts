'use client';

import { useEffect, useState } from 'react';
import { portalAuthHeader } from '@/lib/student/api-publica';
import { mismoPago, type CoberturaReserva, type EstadoCobertura } from '@/lib/student/cobertura-reserva';

/** Pasado esto se deja confirmar sin la respuesta: la reserva no puede depender de una consulta informativa. */
const TOPE_MS = 6000;

async function consultar(studioId: string, sesionId: string, signal: AbortSignal): Promise<EstadoCobertura> {
  try {
    const res = await fetch('/api/public/cobertura-reserva', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await portalAuthHeader()) },
      body: JSON.stringify({ studioId, sesionId }),
      signal,
    });
    const c = res.ok ? await res.json() as CoberturaReserva : null;
    if (c && typeof c.puede === 'boolean') return { fase: 'lista', cobertura: c };
  } catch { /* Sin red o tarde: «se comprobará al confirmar». */ }
  return { fase: 'sin-comprobar' };
}

/** Pregunta al servidor cómo se paga la clase mientras la hoja está abierta. La identidad la pone la sesión. */
export function useCoberturaReserva({ activa, studioId, sesionId }: { activa: boolean; studioId: string; sesionId: string }) {
  const clave = activa ? `${studioId}|${sesionId}` : null;
  const [visto, setVisto] = useState<{ clave: string; estado: EstadoCobertura } | null>(null);

  useEffect(() => {
    if (!clave) return;
    const corte = new AbortController();
    const reloj = setTimeout(() => corte.abort(), TOPE_MS);
    let vivo = true;
    void consultar(studioId, sesionId, corte.signal).then((estado) => { if (vivo) setVisto({ clave, estado }); });
    return () => { vivo = false; clearTimeout(reloj); corte.abort(); setVisto(null); };
  }, [clave, studioId, sesionId]);

  const estado: EstadoCobertura = !clave ? { fase: 'no-procede' } : visto?.clave === clave ? visto.estado : { fase: 'comprobando' };

  /**
   * Se llama al pulsar «Confirmar»: entre abrir la hoja y tocar puede haber cambiado quién paga (otra pestaña, un tope).
   * `false` = ha cambiado, ya se enseña lo nuevo y hay que volver a confirmar. Sin respuesta no se retiene a nadie.
   */
  const recomprobar = async (): Promise<boolean> => {
    if (!clave) return true;
    const corte = new AbortController();
    const reloj = setTimeout(() => corte.abort(), TOPE_MS);
    const nuevo = await consultar(studioId, sesionId, corte.signal);
    clearTimeout(reloj);
    if (nuevo.fase === 'sin-comprobar' || mismoPago(estado, nuevo)) return true;
    setVisto({ clave, estado: nuevo });
    return false;
  };

  return { estado, recomprobar };
}
