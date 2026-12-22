'use client';

import { useCallback, useEffect, useState } from 'react';
import { portalAuthHeader } from '@/lib/student/api-publica';
import { vistaGuardada } from '@/lib/student/useAsync';
import { memoriaVistas } from '@/lib/student/memoria-vistas';
import { personaEnElDispositivo } from '@/lib/student/persona-dispositivo';
import { sinPermiso } from '@/lib/student/cambio-de-persona';
import { useEpocaDePersona } from '@/lib/student/useEpocaDePersona';

/** Lee una ruta de la alumna. `recargar` vuelve a pedirla; `error` solo si no hay nada que enseñar. */
export function useRutaPropia<T>(ruta: string) {
  // Lo último leído (de ESTA persona) se pinta al momento al volver y se refresca por detrás: sin esqueleto repetido.
  const clave = `global::ruta:${ruta}`;
  const epoca = useEpocaDePersona();
  const [estado, setEstado] = useState<{ epoca: number; datos: T | null; error: boolean }>(() => ({ epoca, datos: vistaGuardada<T>(clave), error: false }));
  const [vuelta, setVuelta] = useState(0);
  useEffect(() => {
    let vivo = true;
    void (async () => {
      const persona = personaEnElDispositivo();
      const res = await fetch(ruta, { headers: await portalAuthHeader() }).catch(() => null);
      const datos = res?.ok ? ((await res.json()) as T) : null;
      // Respuesta que llega cuando ya hay otra cuenta delante: no se pinta ni se guarda.
      if (!vivo || personaEnElDispositivo() !== persona) return;
      if (sinPermiso(res?.status)) {
        memoriaVistas.olvidar(clave, persona);
        setEstado({ epoca, datos: null, error: true });
        return;
      }
      if (datos) memoriaVistas.guardar(clave, persona, persona, datos);
      setEstado((e) => {
        const antes = e.epoca === epoca ? e.datos : null;
        return datos ? { epoca, datos, error: false } : { epoca, datos: antes, error: !antes };
      });
    })();
    return () => { vivo = false; };
  }, [ruta, clave, vuelta, epoca]);
  const vigente = estado.epoca === epoca;
  return { datos: vigente ? estado.datos : null, error: vigente && estado.error, recargar: useCallback(() => setVuelta((v) => v + 1), []) };
}
