'use client';

import { createContext, useContext } from 'react';
import { useCoincideMedio } from '@/lib/hooks/use-coincide-medio';

/** Si este estudio ve el panel del teléfono con la forma nueva. Lo pone `DashboardShell`; fuera del panel es `false`. */
export const PanelMovilContext = createContext(false);

/**
 * El teléfono, y la tableta de pie: táctil y sin sitio para las tablas junto al menú lateral. Tumbada (desde 1024) es el panel del ordenador.
 * El mismo corte que `app/estilos/panel-movil.css` y `components/movil/movil.css`.
 */
export const MEDIO_PANEL_MOVIL = '(max-width: 767.98px), (max-width: 1023.98px) and (pointer: coarse)';

/** ¿Se está pintando ahora la forma nueva? */
export function usePanelMovil(): boolean {
  const piloto = useContext(PanelMovilContext);
  const estrecho = useCoincideMedio(MEDIO_PANEL_MOVIL);
  return piloto && estrecho;
}
