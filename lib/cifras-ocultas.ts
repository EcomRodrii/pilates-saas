'use client';

import { useSyncExternalStore } from 'react';

// «Ocultar cifras», guardado en este dispositivo y no en el estudio. Lo leen el panel (`lib/panel-privacy.tsx`) y Tentare
// Manager, que no comparten proveedor: así, ocultarlas en uno las oculta en el otro.
const CLAVE = 'panel-privacidad';
const oyentes = new Set<() => void>();
/** Lo elegido en esta visita, por si el navegador no deja guardar. */
let enMemoria: boolean | null = null;

function leer(): boolean {
  if (enMemoria !== null) return enMemoria;
  try { return localStorage.getItem(CLAVE) === '1'; } catch { return false; }
}

function suscribir(avisar: () => void) {
  const deOtraPestana = (e: StorageEvent) => { if (e.key === CLAVE) { enMemoria = null; avisar(); } };
  oyentes.add(avisar);
  window.addEventListener('storage', deOtraPestana);
  return () => { oyentes.delete(avisar); window.removeEventListener('storage', deOtraPestana); };
}

export function cambiarCifrasOcultas(ocultas: boolean) {
  enMemoria = ocultas;
  try { localStorage.setItem(CLAVE, ocultas ? '1' : '0'); } catch { /* sin almacenamiento: vale para esta visita */ }
  for (const avisar of oyentes) avisar();
}

export function useCifrasOcultas(): boolean {
  return useSyncExternalStore(suscribir, leer, () => false);
}
