'use client';

import { createContext, useContext } from 'react';
import { cambiarCifrasOcultas, useCifrasOcultas } from './cifras-ocultas';

// Modo privacidad del panel, por navegador y no por estudio (lib/cifras-ocultas.ts). Existe porque recepción trabaja con el
// panel abierto en un mostrador: si se levanta un momento, cualquiera que
// pase por delante puede leer ingresos, facturas y cobros pendientes. Un
// clic los difumina sin cerrar sesión ni perder lo que se estaba haciendo.
interface PanelPrivacyValue {
  oculto: boolean;
  setOculto: (v: boolean) => void;
}

const PanelPrivacyContext = createContext<PanelPrivacyValue | null>(null);

export function usePanelPrivacy(): PanelPrivacyValue {
  const ctx = useContext(PanelPrivacyContext);
  if (!ctx) throw new Error('usePanelPrivacy debe usarse dentro de PanelPrivacyProvider');
  return ctx;
}

export function PanelPrivacyProvider({ children }: { children: React.ReactNode }) {
  const oculto = useCifrasOcultas();

  return (
    <PanelPrivacyContext.Provider value={{ oculto, setOculto: cambiarCifrasOcultas }}>
      {children}
    </PanelPrivacyContext.Provider>
  );
}
