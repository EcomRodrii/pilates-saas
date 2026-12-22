'use client';

import { useEffect } from 'react';
import { LATIDO_MS } from '@/lib/student/amigas-reglas';
import { latir } from '@/lib/student/amigas';

/** «En línea»: solo con la app a la vista. */
export function useLatido(studioId: string, activo: boolean) {
  useEffect(() => {
    if (!activo) return;
    const si = () => { if (document.visibilityState === 'visible') void latir(studioId); };
    si();
    const t = window.setInterval(si, LATIDO_MS);
    document.addEventListener('visibilitychange', si);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', si); };
  }, [studioId, activo]);
}
