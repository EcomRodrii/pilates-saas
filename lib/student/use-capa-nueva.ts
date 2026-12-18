'use client';

import { useSyncExternalStore } from 'react';
import { capaGlobalActiva, encendidaDeSerie } from '@/lib/app-nativa/capa-global';

const nada = () => () => {};

/** ¿La app del estudio va con el diseño nuevo? Mismo interruptor que la capa global (encendido de serie). */
export function useCapaNueva(): boolean {
  return useSyncExternalStore(nada, capaGlobalActiva, () => encendidaDeSerie(process.env.NEXT_PUBLIC_APP_CAPA_GLOBAL));
}
