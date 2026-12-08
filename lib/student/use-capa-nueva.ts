'use client';

import { useSyncExternalStore } from 'react';
import { capaGlobalActiva } from '@/lib/app-nativa/capa-global';

const nada = () => () => {};

/** ¿La app del estudio va con el diseño nuevo? Mismo interruptor que la capa global (apagado de serie). */
export function useCapaNueva(): boolean {
  return useSyncExternalStore(nada, capaGlobalActiva, () => process.env.NEXT_PUBLIC_APP_CAPA_GLOBAL?.trim() === 'on');
}
