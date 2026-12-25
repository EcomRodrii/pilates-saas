// Los avisos del equipo en ESTE dispositivo: dejar de recibirlos (al cerrar sesión, o mientras esté de kiosco en la puerta)
// y volver a recibirlos. Best-effort: ni cerrar sesión ni el kiosco pueden depender de esto.

// Sin `import()`: sin red, un trozo sin descargar falla y los avisos se quedaban vivos.
import { contextoPushPanel, soltarDispositivoEnServidor } from '@/lib/notifications/push-client';
import { leerSesionGuardada } from './cliente';

async function cabeceras(): Promise<Record<string, string>> {
  const sesion = await leerSesionGuardada().catch(() => null);
  return sesion ? { Authorization: `Bearer ${sesion.access_token}` } : {};
}

export async function callarDispositivo(): Promise<void> {
  try {
    await soltarDispositivoEnServidor(cabeceras);
  } catch { /* seguirá recibiéndolos */ }
}

/** Solo si ya los tenía: con el permiso y la suscripción del navegador puestos, se vuelve a apuntar en el servidor. */
export async function reanudarAvisos(studioId: string): Promise<void> {
  try {
    await contextoPushPanel(studioId, cabeceras);
  } catch { /* se apunta al abrir las preferencias de avisos */ }
}
