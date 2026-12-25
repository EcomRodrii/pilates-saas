// Sacar este iPhone de APNs. En su propio módulo porque lo carga `lib/auth-context.tsx`, que va en todas las páginas:
// así la web no arrastra el resto del puente (puente.ts).

import { esNativoSegun } from './plataforma.ts';

/**
 * Este aparato deja de recibir push, sin depender de la red ni del servidor (solo afecta a este
 * iPhone). El siguiente `registrarPushNativo` lo vuelve a apuntar. Nunca lanza: dice si lo consiguió.
 */
export async function quitarPushNativo(): Promise<boolean> {
  if (typeof window === 'undefined' || !esNativoSegun((window as unknown as { Capacitor?: unknown }).Capacitor)) return false;
  try {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    await PushNotifications.unregister();
    return true;
  } catch {
    return false; // cerrar sesión no puede depender de esto
  }
}
