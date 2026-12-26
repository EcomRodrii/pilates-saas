'use client';

import { useEffect } from 'react';
import { esErrorDeVersion, tocaRecargar } from '@/lib/student/error-de-version';

const CLAVE_RECARGA = 'tentare:recarga-por-version';

/**
 * Para las pantallas de error: se acaba de publicar una versión y la que estaba abierta pedía trozos de la anterior.
 * «Reintentar» no lo arregla (el trozo ya no existe); recargar entera, sí. Como mucho una vez por minuto.
 */
export function useRecargaPorVersion(error: Error): void {
  useEffect(() => {
    if (!esErrorDeVersion(error)) return;
    try {
      if (!tocaRecargar(sessionStorage.getItem(CLAVE_RECARGA), Date.now())) return;
      sessionStorage.setItem(CLAVE_RECARGA, String(Date.now()));
    } catch { return; /* sin almacenamiento no hay freno para el bucle */ }
    window.location.reload();
  }, [error]);
}
