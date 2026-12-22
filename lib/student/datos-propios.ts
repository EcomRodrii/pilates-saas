'use client';

import { useCallback, useEffect, useState } from 'react';
import { portalAuthHeader } from '@/lib/student/api-publica';
import { vistaGuardada } from '@/lib/student/useAsync';
import { memoriaVistas } from '@/lib/student/memoria-vistas';
import { personaEnElDispositivo } from '@/lib/student/persona-dispositivo';

/** Lee una ruta de la alumna. `recargar` vuelve a pedirla; `error` solo si no hay nada que enseñar. */
export function useRutaPropia<T>(ruta: string) {
  // Lo último leído (de ESTA persona) se pinta al momento al volver y se refresca por detrás: sin esqueleto repetido.
  const clave = `global::ruta:${ruta}`;
  const [estado, setEstado] = useState<{ datos: T | null; error: boolean }>(() => ({ datos: vistaGuardada<T>(clave), error: false }));
  const [vuelta, setVuelta] = useState(0);
  useEffect(() => {
    let vivo = true;
    void (async () => {
      const persona = personaEnElDispositivo();
      const res = await fetch(ruta, { headers: await portalAuthHeader() }).catch(() => null);
      const datos = res?.ok ? ((await res.json()) as T) : null;
      if (datos) memoriaVistas.guardar(clave, persona, personaEnElDispositivo(), datos);
      if (vivo) setEstado((e) => (datos ? { datos, error: false } : { datos: e.datos, error: !e.datos }));
    })();
    return () => { vivo = false; };
  }, [ruta, clave, vuelta]);
  return { ...estado, recargar: useCallback(() => setVuelta((v) => v + 1), []) };
}
