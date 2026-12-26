// La sesión de este dispositivo, sin confundir «ahora no se sabe» con «no hay»: quien lee `null` cierra lo que quede y
// manda al login, y en un kiosco no hay nadie que vuelva a entrar.

import { isAuthRefreshDiscardedError, isAuthRetryableFetchError, type AuthClient, type Session } from '@supabase/auth-js';

type Auth = Pick<InstanceType<typeof AuthClient>, 'getSession'>;

/** Las veces que se relee si otra pestaña renueva justo a la vez. Con una basta; más seguidas, se prueba después. */
const RELECTURAS = 3;

/**
 * ⚠️ Con el token caducado, auth contesta `null` también cuando la sesión sigue guardada y vale:
 * - sin red (como en `lib/auth-context.tsx`);
 * - si otra pestaña la renovó a la vez: tira la suya, y la buena ya está en el dispositivo. Se vuelve a leer.
 */
export async function leerGuardada(auth: Auth): Promise<Session | null | 'no-se-sabe'> {
  for (let i = 0; i < RELECTURAS; i++) {
    const { data: { session }, error } = await auth.getSession();
    if (session) return session;
    if (isAuthRetryableFetchError(error)) return 'no-se-sabe';
    if (!isAuthRefreshDiscardedError(error)) return null;
  }
  return 'no-se-sabe';
}

/** Al preguntar a auth quién es: ¿este error dice que no es nadie, o solo que ahora no contesta? */
export function noContesta(error: { status?: number } | null): boolean {
  const estado = error?.status ?? 0;
  return isAuthRetryableFetchError(error) || isAuthRefreshDiscardedError(error) || estado === 429 || estado >= 500;
}
