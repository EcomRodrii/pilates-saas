'use client';

import { createContext, useContext } from 'react';
import { useCoincideMedio } from '@/lib/hooks/use-coincide-medio';

/** Si este estudio ve el panel del teléfono con la forma nueva. Lo pone `DashboardShell`; fuera del panel es `false`. */
export const PanelMovilContext = createContext(false);

/** ¿Se está pintando ahora la forma nueva del teléfono? El mismo corte que `app/estilos/panel-movil.css`. */
export function usePanelMovil(): boolean {
  const piloto = useContext(PanelMovilContext);
  const estrecho = useCoincideMedio('(max-width: 767.98px)');
  return piloto && estrecho;
}
