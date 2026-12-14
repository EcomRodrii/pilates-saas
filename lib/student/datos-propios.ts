'use client';

import { useCallback, useEffect, useState } from 'react';
import { portalAuthHeader } from '@/lib/student/api-publica';

/** Lee una ruta de la alumna. `recargar` vuelve a pedirla; `error` solo si no hay nada que enseñar. */
export function useRutaPropia<T>(ruta: string) {
  const [estado, setEstado] = useState<{ datos: T | null; error: boolean }>({ datos: null, error: false });
  const [vuelta, setVuelta] = useState(0);
  useEffect(() => {
    let vivo = true;
    void (async () => {
      const res = await fetch(ruta, { headers: await portalAuthHeader() }).catch(() => null);
      const datos = res?.ok ? ((await res.json()) as T) : null;
      if (vivo) setEstado((e) => (datos ? { datos, error: false } : { datos: e.datos, error: !e.datos }));
    })();
    return () => { vivo = false; };
  }, [ruta, vuelta]);
  return { ...estado, recargar: useCallback(() => setVuelta((v) => v + 1), []) };
}
