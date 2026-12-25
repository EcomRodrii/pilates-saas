'use client';

import { useEffect } from 'react';
import { esAppNativa } from '@/lib/nativo/puente';
import { escalaDeTexto } from '@/lib/nativo/escala-texto';

/**
 * «Texto más grande» de iOS: se mide el cuerpo del sistema con una sonda (`font: -apple-system-body`) y se
 * aplica como `--escala-texto`, que multiplica la escala tipográfica de la app con su tope
 * (lib/nativo/escala-texto.ts). Se vuelve a medir al volver a la app: el ajuste se cambia fuera de ella.
 * En la web no hace nada: la variable no existe y vale 1.
 */
export function useEscalaTexto() {
  useEffect(() => {
    if (!esAppNativa()) return;
    const medir = () => {
      const sonda = document.createElement('span');
      sonda.style.cssText = 'font: -apple-system-body; position: absolute; visibility: hidden; pointer-events: none;';
      sonda.textContent = 'A';
      document.body.appendChild(sonda);
      const px = parseFloat(getComputedStyle(sonda).fontSize);
      sonda.remove();
      document.documentElement.style.setProperty('--escala-texto', String(escalaDeTexto(px)));
    };
    medir();
    const alVolver = () => { if (document.visibilityState === 'visible') medir(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => document.removeEventListener('visibilitychange', alVolver);
  }, []);
}
