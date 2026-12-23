'use client';

import { useCallback, useEffect, useState, useRef } from 'react';
import { authHeader } from '@/lib/api-client';
import { leerRespuestaPuedeReservar } from '@/lib/onboarding/puede-reservar';
import type { Aparcada, Hechos } from '@/lib/inicio/motor';
import { DIAS_POSPONER, sumarDias } from '@/lib/inicio/motor';

// Lo que el Inicio pide al servidor. Todo lo demás sale del panel ya cargado.

/**
 * ¿Puede reservar una clienta nueva? El veredicto es el del servidor (`lib/onboarding/puede-reservar.ts`).
 * Se vuelve a preguntar cuando cambia algo que lo decide (`huella`) y al volver a la pestaña, que es
 * como se entera de lo que se hizo en otra (conectar Stripe, por ejemplo). `null` = sin respuesta.
 */
export function usePuedeReservar(habilitado: boolean, huella: string): Hechos['puedeReservar'] {
  const [veredicto, setVeredicto] = useState<Hechos['puedeReservar']>(null);
  const [vuelta, setVuelta] = useState(0);

  useEffect(() => {
    if (!habilitado) return;
    let ultima = Date.now();
    const alVolver = () => {
      if (document.visibilityState !== 'visible' || Date.now() - ultima < 30_000) return;
      ultima = Date.now();
      setVuelta(v => v + 1);
    };
    document.addEventListener('visibilitychange', alVolver);
    return () => document.removeEventListener('visibilitychange', alVolver);
  }, [habilitado]);

  useEffect(() => {
    if (!habilitado) return;
    const ctrl = new AbortController();
    authHeader()
      .then(headers => fetch('/api/onboarding/puede-reservar', { headers, signal: ctrl.signal }))
      .then(async res => (res.ok ? leerRespuestaPuedeReservar(await res.json()) : null))
      .catch(() => null)
      .then(r => {
        if (ctrl.signal.aborted) return;
        setVeredicto(r && 'estado' in r ? (r as Hechos['puedeReservar']) : null);
      });
    return () => ctrl.abort();
  }, [habilitado, huella, vuelta]);

  return veredicto;
}

/** La edición publicada, con los textos que manda el servidor. */
export type EdicionInicio = NonNullable<Hechos['edicion']> & { marca: string; periodo: string; lema: string };

interface Preferencias {
  aparcadas: Record<string, Aparcada>;
  edicion: EdicionInicio | null;
}

/**
 * Tarjetas aparcadas y edición publicada. `null` mientras no se sepa: sin saber lo aparcado no se
 * pinta ninguna tarjeta que se pueda aparcar (si no, lo descartado parpadea en cada visita).
 */
export function usePreferenciasInicio(studioId: string | null, hoy: string) {
  const [datos, setDatos] = useState<Preferencias | null>(null);
  const [error, setError] = useState<string | null>(null);
  // El servidor reescribe el jsonb entero: dos POST a la vez se pisan, así que van en fila.
  const cola = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    if (!studioId) return;
    const ctrl = new AbortController();
    authHeader()
      .then(headers => fetch('/api/inicio', { headers, signal: ctrl.signal }))
      .then(async res => (res.ok ? ((await res.json()) as Partial<Preferencias>) : null))
      .catch(() => null)
      .then(d => {
        if (ctrl.signal.aborted) return;
        setDatos({ aparcadas: d?.aparcadas ?? {}, edicion: d?.edicion ?? null });
      });
    return () => ctrl.abort();
  }, [studioId]);

  const aparcar = useCallback(async (tarjeta: string, accion: 'posponer' | 'descartar') => {
    setError(null);
    const aparcada: Aparcada = { hasta: accion === 'descartar' ? null : sumarDias(hoy, DIAS_POSPONER - 1), por: '', en: hoy };
    setDatos(d => d && { ...d, aparcadas: { ...d.aparcadas, [tarjeta]: aparcada } });
    const envio = cola.current.then(() => authHeader())
      .then(headers => fetch('/api/inicio', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ tarjeta, accion }),
      }))
      .then(r => r.ok)
      .catch(() => false);
    cola.current = envio;
    const ok = await envio;
    if (ok) return;
    // No se guardó: la tarjeta vuelve y se dice, en vez de desaparecer solo en esta pantalla.
    setError('No se ha podido guardar. La tarjeta sigue ahí; prueba otra vez.');
    setDatos(d => {
      if (!d) return d;
      const aparcadas = { ...d.aparcadas };
      delete aparcadas[tarjeta];
      return { ...d, aparcadas };
    });
  }, [hoy]);

  return { datos, aparcar, error };
}
