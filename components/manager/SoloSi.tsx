'use client';

// Las pantallas de quien lleva el estudio. Quien llegue por la dirección con otro rol va a la suya (`siNo`) o, si no
// tiene, a Hoy. La cerradura está en cada ruta del servidor; esto evita que su «no» se lea como un fallo.

import { useEffect, type ReactNode } from 'react';
import { useRouter } from './enlace';
import { INICIO_MANAGER } from '@/lib/gestion/rutas';

export function SoloSi({ puede, siNo = INICIO_MANAGER, children }: { puede: boolean; siNo?: string; children: ReactNode }) {
  const router = useRouter();
  useEffect(() => { if (!puede) router.replace(siNo); }, [puede, siNo, router]);
  return puede ? children : null;
}
