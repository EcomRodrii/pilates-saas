'use client';

// Las pantallas de jornada, ausencias y disponibilidad son del instructor. Quien llegue por la URL con
// otro rol vuelve a Hoy. La cerradura está en `/api/portal/instructora/*`; esto evita que su «no» se
// lea como sesión caducada.

import type { ReactNode } from 'react';
import { useManager } from './contexto';
import { SoloSi } from './SoloSi';

export function SoloInstructor({ children }: { children: ReactNode }) {
  return <SoloSi puede={useManager().sesion.rol === 'INSTRUCTOR'}>{children}</SoloSi>;
}
