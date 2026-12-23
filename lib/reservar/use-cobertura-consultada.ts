'use client';

// La consulta de «cómo se paga esta clase» mientras se mira, compartida por la hoja de la app y la ficha de la web.
import { useEffect, useRef, useState } from 'react';
import { mismoPago, type CoberturaReserva, type EstadoCobertura } from '../student/cobertura-reserva.ts';

/** Pasado esto se deja confirmar sin la respuesta: la reserva no puede depender de una consulta informativa. */
const TOPE_MS = 6000;

/** `null` = no ha contestado nada útil. Tiene que ser estable entre renders (`useCallback`). */
export type ConsultaCobertura = (sesionId: string, signal: AbortSignal) => Promise<CoberturaReserva | null>;

async function pedir(consultar: ConsultaCobertura, sesionId: string, signal: AbortSignal): Promise<EstadoCobertura> {
  const cortada = new Promise<null>((resolver) => signal.addEventListener('abort', () => resolver(null)));
  try {
    const c = await Promise.race([consultar(sesionId, signal), cortada]);
    if (c) return { fase: 'lista', cobertura: c };
  } catch { /* Sin red o tarde: «se comprobará al confirmar». */ }
  return { fase: 'sin-comprobar' };
}

export function useCoberturaConsultada(consultar: ConsultaCobertura | null, sesionId: string) {
  const clave = consultar ? sesionId : null;
  const [visto, setVisto] = useState<{ clave: string; estado: EstadoCobertura } | null>(null);

  useEffect(() => {
    if (!clave || !consultar) return;
    const corte = new AbortController();
    const reloj = setTimeout(() => corte.abort(), TOPE_MS);
    let vivo = true;
    void pedir(consultar, clave, corte.signal).then((estado) => { if (vivo) setVisto({ clave, estado }); });
    return () => { vivo = false; clearTimeout(reloj); corte.abort(); setVisto(null); };
  }, [clave, consultar]);

  const estado: EstadoCobertura = !clave ? { fase: 'no-procede' } : visto?.clave === clave ? visto.estado : { fase: 'comprobando' };

  // Sube cada vez que se deja de mirar lo que se miraba: una recomprobación que llegue después ya no vale.
  const tandaRef = useRef(0);
  useEffect(() => () => { tandaRef.current += 1; }, [clave, consultar]);

  /**
   * Se llama al pulsar «Reservar»: entre abrir la clase y tocar puede haber cambiado quién paga (otra pestaña, un tope).
   * `false` = no se sigue: ha cambiado, el servidor dice que no, o ya se mira otra clase. Sin respuesta no se retiene a
   * nadie.
   */
  const recomprobar = async (): Promise<boolean> => {
    if (!clave || !consultar) return true;
    const corte = new AbortController();
    const reloj = setTimeout(() => corte.abort(), TOPE_MS);
    const tanda = tandaRef.current;
    const nuevo = await pedir(consultar, clave, corte.signal);
    clearTimeout(reloj);
    if (tandaRef.current !== tanda) return false;
    if (nuevo.fase === 'sin-comprobar') return true;
    // Un «no» que sigue siendo «no» tampoco deja seguir: hay atajos que no pasan por el botón bloqueado.
    if (!(nuevo.fase === 'lista' && !nuevo.cobertura.puede) && mismoPago(estado, nuevo)) return true;
    setVisto({ clave, estado: nuevo });
    return false;
  };

  return { estado, recomprobar };
}
