'use client';

import { useEffect, useState } from 'react';
import { enVistaPreviaDelPanel } from '@/lib/student/vista-previa-panel';

/**
 * Lo que el editor está escribiendo y aún no ha guardado. Solo dentro del marco de la vista previa y solo desde la
 * misma web que lo enmarca; `undefined` = no hay borrador y la app pinta lo publicado.
 */
export function useBorradorDelEditor<T>(tipo: string, tipoListo: string, campo: string): T | undefined {
  const [borrador, setBorrador] = useState<T | undefined>(undefined);
  useEffect(() => {
    if (!enVistaPreviaDelPanel()) return;
    const oir = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== window.parent) return;
      if (e.data?.tipo === tipo) setBorrador(e.data[campo] as T);
    };
    window.addEventListener('message', oir);
    window.parent.postMessage({ tipo: tipoListo }, window.location.origin);
    return () => window.removeEventListener('message', oir);
  }, [tipo, tipoListo, campo]);
  return borrador;
}

/** Baja hasta lo que se está editando moviendo solo la app: `scrollIntoView` movería también la página del panel. */
export function bajarHasta(el: HTMLElement | null): void {
  if (!el) return;
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (p.scrollHeight > p.clientHeight && /auto|scroll/.test(getComputedStyle(p).overflowY)) {
      p.scrollTop += el.getBoundingClientRect().top - p.getBoundingClientRect().top - 120;
      return;
    }
  }
  window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - 120 });
}
