'use client';

import { useEffect, useState } from 'react';

/** La hora de ahora, al día cada `cadaMs` (las filas «En curso» y la lista que abre o cierra). */
export function useAhora(cadaMs = 30_000): number {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setAhora(Date.now()), cadaMs);
    const alVolver = () => { if (document.visibilityState === 'visible') setAhora(Date.now()); };
    document.addEventListener('visibilitychange', alVolver);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', alVolver); };
  }, [cadaMs]);
  return ahora;
}

/**
 * Si se está usando un teclado de verdad (`<html data-teclado>`): solo entonces se dibuja el aro de foco (marco.css). El de la
 * pantalla solo escribe en los campos; Tab, o una tecla fuera de ellos, no puede venir de ahí.
 */
export function useAroDeTeclado(): void {
  useEffect(() => {
    const raiz = document.documentElement;
    const tecla = (e: KeyboardEvent) => {
      const enCampo = e.target instanceof Element && e.target.matches('input, textarea, [contenteditable]');
      if (e.key === 'Tab' || !enCampo) raiz.dataset.teclado = '';
    };
    const dedo = () => { delete raiz.dataset.teclado; };
    document.addEventListener('keydown', tecla, true);
    document.addEventListener('pointerdown', dedo, true);
    return () => {
      document.removeEventListener('keydown', tecla, true);
      document.removeEventListener('pointerdown', dedo, true);
    };
  }, []);
}

/** Si el dispositivo dice que tiene red. Marcar sin ella no se ofrece. */
export function useEnLinea(): boolean {
  const [enLinea, setEnLinea] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const si = () => setEnLinea(true);
    const no = () => setEnLinea(false);
    window.addEventListener('online', si);
    window.addEventListener('offline', no);
    return () => { window.removeEventListener('online', si); window.removeEventListener('offline', no); };
  }, []);
  return enLinea;
}
