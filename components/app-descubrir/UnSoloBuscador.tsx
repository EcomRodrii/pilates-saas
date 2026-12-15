'use client';

// Un solo buscador: con el diseño nuevo, «Descubrir» lleva a «Buscar» (misma lista, con el mapa de Apple).
import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useCapaNueva } from '@/lib/student/use-capa-nueva';

export function UnSoloBuscador({ children }: { children: React.ReactNode }) {
  const nueva = useCapaNueva();
  const ruta = usePathname();
  const r = useRouter();
  useEffect(() => {
    if (nueva) r.replace(ruta.replace(/^\/app\/descubrir/, '/app/buscar'));
  }, [nueva, ruta, r]);
  return nueva ? null : children;
}
