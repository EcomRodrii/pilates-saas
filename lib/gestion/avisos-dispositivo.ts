// Los avisos del equipo en ESTE dispositivo: dejar de recibirlos (al cerrar sesión, o mientras esté de kiosco en la puerta)
// y volver a recibirlos. En el navegador van por Web Push; en la app Tentare Manager, por APNs.
// Best-effort: ni cerrar sesión ni el kiosco pueden depender de esto.

// Sin `import()` en el navegador: sin red, un trozo sin descargar falla y los avisos se quedaban vivos.
import { avisosDeLaApp, enAppManager, soltarAvisosDeLaApp } from '@/lib/app-manager/avisos';
import { contextoPushPanel, soltarDispositivoEnServidor } from '@/lib/notifications/push-client';
import { leerSesionGuardada } from './cliente';

async function cabeceras(): Promise<Record<string, string>> {
  const sesion = await leerSesionGuardada().catch(() => null);
  return sesion ? { Authorization: `Bearer ${sesion.access_token}` } : {};
}

/** El circuito de la app con la sesión de Manager. */
export const avisosNativos = () => avisosDeLaApp(cabeceras);

export async function callarDispositivo(): Promise<void> {
  if (enAppManager()) return soltarAvisosDeLaApp(cabeceras);
  try {
    await soltarDispositivoEnServidor(cabeceras);
  } catch { /* seguirá recibiéndolos */ }
}

/** Al salir del kiosco lo piden a la vez él y el marco de Manager: en la app es un solo registro. */
let reanudando: Promise<void> | null = null;

/** Solo si ya los tenía: con el permiso y la suscripción puestos, se vuelve a apuntar en el servidor. */
export async function reanudarAvisos(studioId: string): Promise<void> {
  if (enAppManager()) {
    reanudando ??= avisosNativos().then((n) => n.renovarPushNativo(studioId)).catch(() => {}).finally(() => { reanudando = null; });
    return reanudando;
  }
  try {
    await contextoPushPanel(studioId, cabeceras);
  } catch { /* se apunta al abrir las preferencias de avisos */ }
}
