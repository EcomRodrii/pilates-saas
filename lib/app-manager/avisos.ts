// Los avisos en la app Tentare Manager: APNs, con el mismo circuito que la app de la alumna
// (`lib/student/push-nativo.ts`) y la sesión del equipo.

import { esAppManager } from './reglas.ts';
import { quitarPushNativo } from '../nativo/quitar-push.ts';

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
export async function soltarAvisosDeLaApp(cabeceras: Cabeceras, esperaMs?: number): Promise<void> {
  if (!enAppManager()) return;
  try { await (await avisosDeLaApp(cabeceras)).soltarPushNativo(esperaMs); } catch { await quitarPushNativo(); }
}

/** Quedarse sin sesión no retiene la salida más que esto. */
const PLAZO_SIN_SESION_MS = 2000;

/**
 * La sesión se ha acabado sola (caducó o se cerró desde otro sitio): sin nadie dentro, este iPhone sale de APNs, porque
 * los avisos llevan nombres. No espera al servidor, que ya no la reconoce. Al volver a entrar se registra otra vez.
 */
export async function callarSinSesion(): Promise<void> {
  if (!enAppManager()) return;
  let plazo: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    soltarAvisosDeLaApp(async () => ({}), 0),
    new Promise<void>((ok) => { plazo = setTimeout(ok, PLAZO_SIN_SESION_MS); }),
  ]);
  clearTimeout(plazo);
}
