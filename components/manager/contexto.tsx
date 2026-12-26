'use client';

import { createContext, useContext } from 'react';
import type { SesionGestion } from '@/lib/gestion/cliente';

export interface ContextoManager {
  sesion: SesionGestion;
  /** La app arrancó sin red con la última sesión guardada: lo que se ve puede no estar al día. */
  sinRed: boolean;
  /** La sesión dejó de valer en el servidor: a entrar otra vez. */
  alCaducar: () => void;
  salir: () => Promise<void>;
  /** Tras guardar su nombre o el ajuste del QR: que el resto de pantallas no siga con lo de antes. */
  cambiarSesion: (cambios: Partial<Pick<SesionGestion, 'nombre' | 'qrAcceso'>>) => void;
}

export const Contexto = createContext<ContextoManager | null>(null);

export function useManager(): ContextoManager {
  const c = useContext(Contexto);
  if (!c) throw new Error('useManager fuera de ShellManager');
  return c;
}
