'use client';

// Las pantallas de jornada, ausencias y disponibilidad son del instructor. Quien llegue por la URL con
// otro rol vuelve a Hoy. La cerradura está en `/api/portal/instructora/*`; esto evita que su «no» se
// lea como sesión caducada.

import { useEffect, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useManager } from './contexto';

export function SoloInstructor({ children }: { children: ReactNode }) {
  const { sesion } = useManager();
  const router = useRouter();
  const esInstructor = sesion.rol === 'INSTRUCTOR';
  useEffect(() => { if (!esInstructor) router.replace('/manager/hoy'); }, [esInstructor, router]);
  return esInstructor ? children : null;
}
