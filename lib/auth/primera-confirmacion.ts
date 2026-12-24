// El código que confirma una cuenta por primera vez es la primera prueba de quién es su correo. La
// contraseña que queda en la cuenta es la que escribe esa persona al confirmar, o una al azar si en esa
// pantalla no ha escrito ninguna (entra con el código, o la pone después).

import { randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cambiarContrasenaConSuSesion } from '@/lib/cuenta/contrasena-gotrue';

const alAzar = () => `${randomBytes(32).toString('base64url')}aA1!`;

/** Con la clave de servicio: cierra las sesiones y anula los códigos pendientes. Dos intentos. */
async function ponerAlAzar(admin: SupabaseClient, userId: string): Promise<void> {
  let ultimo: unknown;
  for (let intento = 0; intento < 2; intento++) {
    const { error } = await admin.auth.admin.updateUserById(userId, { password: alAzar() });
    if (!error) return;
    ultimo = error;
  }
  throw ultimo;
}

/**
 * Antes de generar desde el servidor un enlace que confirma la cuenta (no pasa por el código): si todavía
 * no está confirmada, la contraseña que tenga no se conserva. Va ANTES de generar el enlace.
 */
export async function anularContrasenaSinConfirmar(admin: SupabaseClient, email: string): Promise<void> {
  const id = await cuentaSinConfirmar(admin, email.trim().toLowerCase());
  if (id) await ponerAlAzar(admin, id);
}

/** El id de la cuenta de este correo si todavía no está confirmada; null si no. Lanza si no se puede saber. */
export async function cuentaSinConfirmar(admin: SupabaseClient, email: string): Promise<string | null> {
  const { data: id, error } = await admin.rpc('plataforma_uid_por_email', { p_email: email });
  if (error) throw error;
  if (typeof id !== 'string' || !id) return null;
  const { data, error: errorCuenta } = await admin.auth.admin.getUserById(id);
  if (errorCuenta) throw errorCuenta;
  return data.user && !data.user.email_confirmed_at ? id : null;
}

/** Con la sesión recién abierta. `false` = no ha quedado puesta y esa sesión no se puede entregar. */
export async function fijarContrasenaAlConfirmar(p: {
  admin: SupabaseClient; userId: string; url: string; anonKey: string; token: string; contrasena?: unknown;
}): Promise<boolean> {
  // 72 es el máximo de GoTrue (bcrypt).
  const suya = typeof p.contrasena === 'string' && p.contrasena.length >= 8 && p.contrasena.length <= 72 ? p.contrasena : null;
  for (const contrasena of suya ? [suya, alAzar()] : [alAzar()]) {
    // Con su propia sesión y no con la clave de servicio, que cerraría también la que se acaba de abrir.
    try {
      const r = await cambiarContrasenaConSuSesion({ url: p.url, anonKey: p.anonKey, token: p.token, contrasena });
      if (r.resultado === 'ok') return true;
    } catch {
      // Fallo de red: se sigue con el respaldo de abajo, que no puede quedarse sin intentar.
      break;
    }
  }
  await ponerAlAzar(p.admin, p.userId);
  return false;
}
