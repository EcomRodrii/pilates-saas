// Los avisos en la app Tentare Manager: APNs, con el mismo circuito que la app de la alumna
// (`lib/student/push-nativo.ts`) y la sesión del equipo.

import { esAppManager } from './reglas.ts';
import { quitarPushNativo } from '../nativo/puente.ts';

type Cabeceras = () => Promise<Record<string, string>>;

export const enAppManager = () => typeof navigator !== 'undefined' && esAppManager(navigator.userAgent);

/** El circuito de la app. Se pide al abrir Manager, así que al salir sin red ya está en memoria. */
export async function avisosDeLaApp(cabeceras: Cabeceras) {
  const nativo = await import('@/lib/student/push-nativo');
  nativo.usarSesionDelEquipo(cabeceras);
  return nativo;
}

/**
 * Este iPhone deja de recibir los avisos de quien sale. Si el circuito no se puede ni cargar (sin red), al menos el
 * aparato se quita de APNs, que no necesita servidor. Fuera de la app no hace nada: allí van por el navegador.
 */
export async function soltarAvisosDeLaApp(cabeceras: Cabeceras): Promise<void> {
  if (!enAppManager()) return;
  try { await (await avisosDeLaApp(cabeceras)).soltarPushNativo(); } catch { await quitarPushNativo(); }
}
