'use client';

import { useEffect, useState } from 'react';
import { catalogo } from './catalogo';
import { getTablon } from './comunidad';
import { hayEventosPorVenir, type LoQueOfrece } from './pestanas-estudio';

// Qué pestañas opcionales tiene este estudio. Se pregunta una vez por estudio y sesión de página; lo que falle no sale.
const memoria = new Map<string, LoQueOfrece>();

export function useLoQueOfrece(slug: string, studioId: string, activo: boolean): LoQueOfrece {
  const [estado, setEstado] = useState<{ slug: string; o: LoQueOfrece }>(() => ({ slug, o: memoria.get(slug) ?? {} }));
  useEffect(() => {
    if (!activo || memoria.has(slug)) return;
    let vivo = true;
    void Promise.all([
      catalogo(slug).catch(() => null),
      getTablon(studioId),
      fetch(`/api/public/regalo/info?slug=${encodeURIComponent(slug)}`).then((r) => (r.ok ? r.json() as Promise<{ aLaVenta?: boolean }> : null)).catch(() => null),
    ]).then(([d, posts, regalo]) => {
      const o: LoQueOfrece = {
        citas: (d?.citasServicios ?? []).length > 0,
        productos: (d?.productosFisicos ?? []).length > 0,
        eventos: hayEventosPorVenir(posts ?? [], Date.now()),
        regalo: regalo?.aLaVenta === true,
      };
      if (d && posts) memoria.set(slug, o);
      if (vivo) setEstado({ slug, o });
    });
    return () => { vivo = false; };
  }, [slug, studioId, activo]);
  return estado.slug === slug ? estado.o : (memoria.get(slug) ?? {});
}
