'use client';

import { useSyncExternalStore } from 'react';
import { enTelefono } from '@/lib/gestion/direcciones';
import { esPilotoListasMovil } from '@/lib/pilotos';

/** ¿Se pinta la disposición nueva de las listas? Teléfono y estudio piloto. Solo decide cómo se ve. */
export function useListaMovil(studioId: string | null | undefined): boolean {
  const telefono = useSyncExternalStore(() => () => {}, enTelefono, () => false);
  return telefono && esPilotoListasMovil(studioId);
}
