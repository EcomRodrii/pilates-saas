'use client';

// Un solo buscador: «Descubrir» lleva a «Buscar» (misma lista, con el mapa de Apple).
import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { conQuery } from '@/lib/student/con-query';

export function UnSoloBuscador() {
  const ruta = usePathname();
  const r = useRouter();
  useEffect(() => {
    r.replace(conQuery(ruta.replace(/^\/app\/descubrir/, '/app/buscar'), window.location.search, ['q']));
  }, [ruta, r]);
  return null;
}
