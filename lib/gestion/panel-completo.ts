'use client';

// La marca que dice al proxy que este teléfono ve las pantallas del panel (`COOKIE_PANEL_COMPLETO`).
// Es solo de aspecto: cada pantalla y cada ruta del servidor miran los permisos por su cuenta. No lleva nada de nadie dentro.

import { useEffect, useState } from 'react';
import { COOKIE_PANEL_COMPLETO, enTelefono, esPantallaCompleta } from './direcciones';

const NOMBRE = `${COOKIE_PANEL_COMPLETO}=1`;

export const hayMarcaPanelCompleto = (): boolean =>
  typeof document !== 'undefined' && document.cookie.split('; ').includes(NOMBRE);

/** `true` si ha quedado como se pide: un navegador sin cookies no la guarda. */
export function marcarPanelCompleto(encender: boolean): boolean {
  document.cookie = `${COOKIE_PANEL_COMPLETO}=1; path=/; max-age=${encender ? 31_536_000 : 0}; samesite=lax${window.location.protocol === 'https:' ? '; secure' : ''}`;
  return hayMarcaPanelCompleto() === encender;
}

/** Ya se ha pedido la página otra vez: hasta que se vaya, nada más (dos `reload` seguidos son dos navegaciones). */
let recargando = false;
function recargar(): void {
  recargando = true;
  window.location.reload();
}

/** `true` la primera vez que se pide recargar esta pantalla (en 30 s): sin poder apuntarlo, no se recarga. */
function primeraRecarga(ruta: string): boolean {
  try {
    const antes = JSON.parse(sessionStorage.getItem('tentare-recarga-panel') ?? 'null') as { ruta?: string; t?: number } | null;
    if (antes?.ruta === ruta && Date.now() - (antes.t ?? 0) < 30_000) return false;
    sessionStorage.setItem('tentare-recarga-panel', JSON.stringify({ ruta, t: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

/**
 * Pone o quita la marca y, si la pantalla abierta es de las que cambian, la vuelve a pedir una vez. `null`: aún no se sabe.
 * Solo en un teléfono: en el ordenador el proxy no la mira. Es el único sitio que recarga.
 *
 * `manager`: lo pasa Manager, que no debería estar pintado en una pantalla del panel. Si lo está con la marca ya puesta
 * (el navegador la traía precargada), se pide otra vez. Devuelve la ruta en la que no se ha podido y toca pintar Manager.
 */
export function usePanelCompleto(quiere: boolean | null, manager?: { ruta: string }): string | null {
  const [sinPanel, setSinPanel] = useState<string | null>(null);
  const enManager = !!manager;
  const ruta = manager?.ruta;
  useEffect(() => {
    if (quiere === null || recargando || !enTelefono()) return;
    const aqui = window.location.pathname;
    if (hayMarcaPanelCompleto() !== quiere) {
      if (marcarPanelCompleto(quiere)) {
        if (esPantallaCompleta(aqui)) recargar();
      } else if (quiere && enManager) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- depende de la cookie, que solo existe en el navegador
        setSinPanel(aqui);
      }
      return;
    }
    if (!quiere || !enManager || !esPantallaCompleta(aqui) || new URLSearchParams(window.location.search).has('telefono')) return;
    if (primeraRecarga(aqui)) recargar();
    else setSinPanel(aqui);
  }, [quiere, enManager, ruta]);
  return sinPanel;
}
