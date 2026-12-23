'use client';

import dynamic from 'next/dynamic';
import { useSyncExternalStore } from 'react';
import { esAppManager } from '@/lib/app-manager/reglas';

// El puente nativo (quita el logo del arranque, abre fuera lo que no es nuestro) solo se descarga
// dentro de la app Manager: en la web este componente no pinta nada.
const PuenteNativo = dynamic(() => import('@/components/nativo/PuenteNativo').then((m) => m.PuenteNativo), { ssr: false });

const nada = () => () => {};

export function useAppManager(): boolean {
  return useSyncExternalStore(nada, () => esAppManager(navigator.userAgent), () => false);
}

export function RaizAppManager() {
  return useAppManager() ? <PuenteNativo /> : null;
}
