'use client';

import { useCallback, useEffect, useState } from 'react';
import { portalAuthHeader } from '@/lib/student/api-publica';
import { getAlumna } from '@/lib/student/datos';
import { useFotoUrl } from '@/lib/foto-signed-url';
import { useAsync, vistaGuardada } from '@/lib/student/useAsync';
import { memoriaVistas } from '@/lib/student/memoria-vistas';
import { personaEnElDispositivo } from '@/lib/student/persona-dispositivo';
import type { Progreso, siguientePremioNivel } from '@/lib/student/nivel';

export type MiPerfilGlobal = Progreso & {
  color: string | null; marco: string | null; titulo: string | null; visible: boolean;
  premio: ReturnType<typeof siguientePremioNivel>;
  retos?: string[];
};
type Cambios = Partial<Pick<MiPerfilGlobal, 'color' | 'marco' | 'titulo' | 'visible'>>;

/** `datos === null` = cargando o sin poder leerlo: no se pinta nada. `guardar` devuelve si se guardó. */
export function usePerfilGlobal(studioId: string) {
  // Lo último leído se pinta al momento al volver (por persona) y se refresca por detrás.
  const clave = `global::perfil:${studioId}`;
  const [datos, setDatos] = useState<MiPerfilGlobal | null>(() => vistaGuardada<MiPerfilGlobal>(clave));
  const [error, setError] = useState(false);
  const [vuelta, setVuelta] = useState(0);
  useEffect(() => {
    let vivo = true;
    void (async () => {
      const persona = personaEnElDispositivo();
      const res = await fetch(`/api/public/perfil-global?studioId=${encodeURIComponent(studioId)}`, { headers: await portalAuthHeader() }).catch(() => null);
      const json = res?.ok ? ((await res.json()) as MiPerfilGlobal) : null;
      if (!vivo) return;
      setError(!json);
      if (!json) return;
      memoriaVistas.guardar(clave, persona, personaEnElDispositivo(), json);
      setDatos(json);
    })();
    return () => { vivo = false; };
  }, [studioId, clave, vuelta]);
  const recargar = useCallback(() => { setError(false); setVuelta((v) => v + 1); }, []);
  const guardar = useCallback(async (cambios: Cambios) => {
    const res = await fetch('/api/public/perfil-global', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(await portalAuthHeader()) },
      body: JSON.stringify({ studioId, ...cambios }),
    }).catch(() => null);
    if (res?.ok) {
      const persona = personaEnElDispositivo();
      const antes = vistaGuardada<MiPerfilGlobal>(clave);
      if (antes) memoriaVistas.guardar(clave, persona, persona, { ...antes, ...cambios });
      setDatos((d) => (d ? { ...d, ...cambios } : d));
    }
    return !!res?.ok;
  }, [studioId, clave]);
  return { datos, guardar, error, recargar };
}

/** Su nombre completo y su foto, para la cabecera del perfil. */
export function useMiCara(slug: string, studioId: string) {
  const cargar = useCallback(() => getAlumna(slug), [slug]);
  const { data: alumna } = useAsync(cargar, (d) => !d, `cliente:${slug}:cara`);
  const { url } = useFotoUrl(alumna?.fotoUrl ? alumna.id : null, studioId, 'portal');
  return { nombre: [alumna?.nombre, alumna?.apellidos].filter(Boolean).join(' '), fotoUrl: url };
}
