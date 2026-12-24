// El código que confirma una cuenta por primera vez es la primera prueba de quién es su correo. La
// contraseña que queda en la cuenta es la que escribe esa persona al confirmar, o una al azar si en esa
// pantalla no ha escrito ninguna (entra con el código, o la pone después).

import { randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cambiarContrasenaConSuSesion } from '@/lib/cuenta/contrasena-gotrue';

const alAzar = () => `${randomBytes(32).toString('base64url')}aA1!`;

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
    const r = await cambiarContrasenaConSuSesion({ url: p.url, anonKey: p.anonKey, token: p.token, contrasena });
    if (r.resultado === 'ok') return true;
  }
  const { error } = await p.admin.auth.admin.updateUserById(p.userId, { password: alAzar() });
  if (error) throw error;
  return false;
}
