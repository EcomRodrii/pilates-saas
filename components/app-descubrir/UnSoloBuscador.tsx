'use client';

// Un solo buscador: «Descubrir» lleva a «Buscar» (misma lista, con el mapa de Apple).
import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';

export function UnSoloBuscador() {
  const ruta = usePathname();
  const r = useRouter();
  useEffect(() => {
    r.replace(ruta.replace(/^\/app\/descubrir/, '/app/buscar'));
  }, [ruta, r]);
  return null;
}
