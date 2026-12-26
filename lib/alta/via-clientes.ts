// Cómo va a traer a sus clientes («¿Cómo los traes?» del alta), en ESTE navegador: solo decide a qué pantalla lleva
// luego «Trae a tus clientes» en el panel. Sin guardar, la que le toca por lo que contestó.

import { origenDeSoftware, viaRecomendada, type Via } from './bienvenida-nueva.ts';

const clave = (studioId: string) => `tentare-alta-via:${studioId}`;
const VIAS: readonly Via[] = ['programa', 'magia', 'plantilla'];

/** La plantilla se sube en Clientes › Importar; un archivo de otro programa o un Excel, en la Migración Mágica. */
export function rutaDeVia(via: Via | null): '/migracion' | '/clientas/importar' {
  return via === 'plantilla' ? '/clientas/importar' : '/migracion';
}

export function guardarVia(studioId: string, via: Via): void {
  try { window.localStorage.setItem(clave(studioId), via); } catch { /* sin almacenamiento */ }
}

export function viaElegida(studioId: string, softwareAnterior: string | null | undefined): Via | null {
  const suya = viaRecomendada(origenDeSoftware(softwareAnterior)?.origen ?? null);
  try {
    const v = window.localStorage.getItem(clave(studioId)) as Via | null;
    return v && VIAS.includes(v) ? v : suya;
  } catch {
    return suya;
  }
}
