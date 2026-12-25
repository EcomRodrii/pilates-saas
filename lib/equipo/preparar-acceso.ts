// Antes de mandar el código desde una invitación de equipo: a ese código no puede llegar una cuenta con
// una contraseña que no haya puesto su dueño. Por eso, si la cuenta no existe se crea ya (GoTrue no deja
// que un alta posterior le cambie la contraseña) y, si existe sin confirmar, se le pone una al azar. Una
// cuenta confirmada ya demostró de quién es el correo y no se toca.
//
// Sin `@/`: lo ejecutan también los tests de Node, contra GoTrue local.

import { randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

export interface DepsPrepararAcceso {
  buscarCuenta(email: string): Promise<string | null>;
  /** Crea la cuenta SIN confirmar. No manda ningún correo. */
  crearCuenta(email: string, contrasena: string): Promise<'creada' | 'ya-existe'>;
  estaConfirmada(userId: string): Promise<boolean>;
  ponerContrasena(userId: string, contrasena: string): Promise<void>;
}

/** Con los cuatro tipos de carácter, por si el proyecto los exige. */
export const contrasenaAlAzar = () => `${randomBytes(32).toString('base64url')}aA1!`;

/** Lanza si no puede garantizarlo: entonces no se manda el código. */
export async function prepararCuentaParaCodigo(deps: DepsPrepararAcceso, email: string): Promise<void> {
  let id = await deps.buscarCuenta(email);
  if (!id) {
    if (await deps.crearCuenta(email, contrasenaAlAzar()) === 'creada') return;
    id = await deps.buscarCuenta(email);
    if (!id) throw new Error('preparar-acceso: la cuenta existe y no se encuentra');
  }
  if (await deps.estaConfirmada(id)) return;
  await deps.ponerContrasena(id, contrasenaAlAzar());
}

export function depsDeGoTrue(admin: SupabaseClient): DepsPrepararAcceso {
  return {
    async buscarCuenta(email) {
      // Solo service_role: correo -> id, sin crear nada ni mandar nada.
      const { data, error } = await admin.rpc('plataforma_uid_por_email', { p_email: email });
      if (error) throw error;
      return typeof data === 'string' && data ? data : null;
    },
    async crearCuenta(email, contrasena) {
      const { error } = await admin.auth.admin.createUser({ email, password: contrasena });
      if (!error) return 'creada';
      if (error.code === 'email_exists' || error.code === 'user_already_exists') return 'ya-existe';
      throw error;
    },
    async estaConfirmada(userId) {
      const { data, error } = await admin.auth.admin.getUserById(userId);
      if (error) throw error;
      return Boolean(data.user?.email_confirmed_at);
    },
    async ponerContrasena(userId, contrasena) {
      const { error } = await admin.auth.admin.updateUserById(userId, { password: contrasena });
      if (error) throw error;
    },
  };
}
