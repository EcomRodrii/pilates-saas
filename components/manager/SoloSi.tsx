'use client';

// Las pantallas de quien lleva el estudio. Quien llegue por la URL con otro rol vuelve a Hoy. La cerradura está
// en cada ruta del servidor; esto evita que su «no» se lea como un fallo.

import { useEffect, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { INICIO_MANAGER } from '@/lib/gestion/rutas';

export function SoloSi({ puede, children }: { puede: boolean; children: ReactNode }) {
  const router = useRouter();
  useEffect(() => { if (!puede) router.replace(INICIO_MANAGER); }, [puede, router]);
  return puede ? children : null;
}
