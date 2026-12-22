'use client';

import { useEffect } from 'react';
import { pedirValoracionAppStore, permisoPushNativo } from '@/lib/nativo/puente';

/**
 * Pide la valoración en Inicio a quien ya ha ido a clase: nunca en medio de una reserva ni de un pago.
 * Si el iPhone aún no ha contestado a lo de los avisos, se deja para otro día: dos diálogos seguidos no.
 * Cuándo toca de verdad lo decide el iPhone (ValoracionPlugin.swift), y Apple si lo enseña.
 */
export function useValorarTrasClase(haVenido: boolean): void {
  useEffect(() => {
    if (!haVenido) return;
    let vivo = true;
    const reloj = setTimeout(() => {
      void permisoPushNativo().then((p) => { if (vivo && p !== 'default') void pedirValoracionAppStore(['primera-clase', 'semanas']); });
    }, 1500);
    return () => { vivo = false; clearTimeout(reloj); };
  }, [haVenido]);
}
