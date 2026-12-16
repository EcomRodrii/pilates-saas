'use client';

import { useCallback, useEffect, useState } from 'react';
import { portalAuthHeader } from '@/lib/student/api-publica';
import { getAlumna } from '@/lib/student/datos';
import { useFotoUrl } from '@/lib/foto-signed-url';
import type { Progreso, siguientePremioNivel } from '@/lib/student/nivel';

export type MiPerfilGlobal = Progreso & {
  color: string | null; marco: string | null; titulo: string | null; visible: boolean;
  premio: ReturnType<typeof siguientePremioNivel>;
  retos?: string[];
};
type Cambios = Partial<Pick<MiPerfilGlobal, 'color' | 'marco' | 'titulo' | 'visible'>>;

/** `datos === null` = cargando o sin poder leerlo: no se pinta nada. `guardar` devuelve si se guardó. */
export function usePerfilGlobal(studioId: string) {
  const [datos, setDatos] = useState<MiPerfilGlobal | null>(null);
  const [error, setError] = useState(false);
  const [vuelta, setVuelta] = useState(0);
  useEffect(() => {
    let vivo = true;
    void (async () => {
      const res = await fetch(`/api/public/perfil-global?studioId=${encodeURIComponent(studioId)}`, { headers: await portalAuthHeader() }).catch(() => null);
      const json = res?.ok ? ((await res.json()) as MiPerfilGlobal) : null;
      if (!vivo) return;
      setError(!json);
      if (json) setDatos(json);
    })();
    return () => { vivo = false; };
  }, [studioId, vuelta]);
  const recargar = useCallback(() => { setError(false); setVuelta((v) => v + 1); }, []);
  const guardar = useCallback(async (cambios: Cambios) => {
    const res = await fetch('/api/public/perfil-global', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(await portalAuthHeader()) },
      body: JSON.stringify({ studioId, ...cambios }),
    }).catch(() => null);
    if (res?.ok) setDatos((d) => (d ? { ...d, ...cambios } : d));
    return !!res?.ok;
  }, [studioId]);
  return { datos, guardar, error, recargar };
}

/** Su nombre completo y su foto, para la cabecera del perfil. */
export function useMiCara(slug: string, studioId: string) {
  const [alumna, setAlumna] = useState<Awaited<ReturnType<typeof getAlumna>>>(null);
  useEffect(() => {
    let vivo = true;
    void getAlumna(slug).then((a) => { if (vivo) setAlumna(a); }).catch(() => undefined);
    return () => { vivo = false; };
  }, [slug]);
  const { url } = useFotoUrl(alumna?.fotoUrl ? alumna.id : null, studioId, 'portal');
  return { nombre: [alumna?.nombre, alumna?.apellidos].filter(Boolean).join(' '), fotoUrl: url };
}
