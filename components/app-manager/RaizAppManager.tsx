'use client';

import dynamic from 'next/dynamic';
import { useSyncExternalStore } from 'react';
import { esAppManager, fondoOscuroEnManager } from '@/lib/app-manager/reglas';
import { useRutaPintada } from '@/lib/gestion/ruta-pintada';

// El puente nativo (quita el logo del arranque, abre fuera lo que no es nuestro) solo se descarga
// dentro de la app Manager: en la web este componente no pinta nada.
const PuenteNativo = dynamic(() => import('@/components/nativo/PuenteNativo').then((m) => m.PuenteNativo), { ssr: false });

const nada = () => () => {};

export function useAppManager(): boolean {
  return useSyncExternalStore(nada, () => esAppManager(navigator.userAgent), () => false);
}

function PuenteDeManager() {
  return <PuenteNativo fondoOscuro={fondoOscuroEnManager(useRutaPintada())} />;
}

export function RaizAppManager() {
  return useAppManager() ? <PuenteDeManager /> : null;
}
