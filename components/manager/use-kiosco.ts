'use client';

// Si este dispositivo está en modo kiosco. Se guarda en él: recargar, o quedarse sin luz, no lo saca de ahí.

import { useMemo, useSyncExternalStore } from 'react';
import { marcarPanelCompleto } from '@/lib/gestion/panel-completo';
import { CLAVE_KIOSCO, leerMarca, type MarcaKiosco } from '@/lib/gestion/kiosco-reglas';

const oyentes = new Set<() => void>();
function suscribir(avisar: () => void) {
  oyentes.add(avisar);
  window.addEventListener('storage', avisar);
  // Una página a la que se vuelve con «atrás» puede salir de la memoria del navegador tal como se dejó.
  window.addEventListener('pageshow', avisar);
  return () => { oyentes.delete(avisar); window.removeEventListener('storage', avisar); window.removeEventListener('pageshow', avisar); };
}
function leer(): string | null {
  try { return window.localStorage.getItem(CLAVE_KIOSCO); } catch { return null; }
}

/** Enciende el kiosco (o guarda sus intentos); con `null`, lo apaga. `false` si el navegador no deja guardar. */
export function guardarKiosco(marca: MarcaKiosco | null): boolean {
  try {
    // En la puerta, solo Manager: sus pantallas piden el PIN y las del panel no.
    if (marca) marcarPanelCompleto(false);
    if (marca) window.localStorage.setItem(CLAVE_KIOSCO, JSON.stringify(marca));
    else window.localStorage.removeItem(CLAVE_KIOSCO);
  } catch {
    return false;
  }
  oyentes.forEach((avisar) => avisar());
  return true;
}

/** La marca del kiosco de quien ha entrado; `null` si está apagado. */
export function useKiosco(userId: string | null): MarcaKiosco | null {
  const crudo = useSyncExternalStore(suscribir, leer, () => null);
  const marca = useMemo(() => leerMarca(crudo), [crudo]);
  return marca && marca.userId === userId ? marca : null;
}
