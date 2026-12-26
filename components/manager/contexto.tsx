'use client';

import { createContext, useContext } from 'react';
import type { SesionGestion } from '@/lib/gestion/cliente';
import type { Prueba } from './use-bloqueo';

export interface ContextoManager {
  sesion: SesionGestion;
  /** La app arrancó sin red con la última sesión guardada: lo que se ve puede no estar al día. */
  sinRed: boolean;
  /** Es la última sesión guardada y el servidor aún no la ha confirmado: no se lleva a nadie a otra pantalla por su rol. */
  porComprobar: boolean;
  /** Sin plan elegido todavía. En la app de iOS, nunca: ahí no se compra. */
  prueba: Prueba | null;
  /** La sesión dejó de valer en el servidor: a entrar otra vez. */
  alCaducar: () => void;
  salir: () => Promise<void>;
  /** El estudio está cerrado en Tentare: de él no se enseña nada. */
  cerrado: boolean;
  /** Tras guardar su nombre, el del estudio o el ajuste del QR: que el resto de pantallas no siga con lo de antes. */
  cambiarSesion: (cambios: Partial<Pick<SesionGestion, 'nombre' | 'estudio' | 'qrAcceso'>>) => void;
}

export const Contexto = createContext<ContextoManager | null>(null);

export function useManager(): ContextoManager {
  const c = useContext(Contexto);
  if (!c) throw new Error('useManager fuera de ShellManager');
  return c;
}
