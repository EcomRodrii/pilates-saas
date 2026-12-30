'use client';

// La marca que dice al proxy que este teléfono es de un estudio piloto y ve las pantallas del panel (`COOKIE_PANEL_COMPLETO`).
// Es solo de aspecto: cada pantalla y cada ruta del servidor miran los permisos por su cuenta. No lleva nada de nadie dentro.

import { useEffect } from 'react';
import { COOKIE_PANEL_COMPLETO, enTelefono, esPantallaCompleta } from './direcciones';

const NOMBRE = `${COOKIE_PANEL_COMPLETO}=1`;

export const hayMarcaPanelCompleto = (): boolean =>
  typeof document !== 'undefined' && document.cookie.split('; ').includes(NOMBRE);

/** `true` si ha quedado como se pide: un navegador sin cookies no la guarda. */
export function marcarPanelCompleto(encender: boolean): boolean {
  document.cookie = `${COOKIE_PANEL_COMPLETO}=1; path=/; max-age=${encender ? 31_536_000 : 0}; samesite=lax${window.location.protocol === 'https:' ? '; secure' : ''}`;
  return hayMarcaPanelCompleto() === encender;
}

/**
 * Pone o quita la marca y, si la pantalla abierta es de las que cambian, la vuelve a pedir una vez. `null`: aún no se sabe.
 * Solo en un teléfono: en el ordenador el proxy no la mira.
 */
export function usePanelCompleto(quiere: boolean | null): void {
  useEffect(() => {
    if (quiere === null || !enTelefono() || hayMarcaPanelCompleto() === quiere) return;
    if (marcarPanelCompleto(quiere) && esPantallaCompleta(window.location.pathname)) window.location.reload();
  }, [quiere]);
}
