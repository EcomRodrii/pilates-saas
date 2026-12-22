// Tras cambiar email o contraseña: los dispositivos de las OTRAS sesiones dejan de recibir avisos.
// Sin imports: lo ejercita `node --test`.

type Borrado = PromiseLike<{ error: unknown }> & { neq(columna: string, valor: string): Borrado };
export type AdminDeAvisos = {
  from(tabla: 'push_subscription'): { delete(): { eq(columna: string, valor: string): { or(filtro: string): Borrado } } };
};

/**
 * Borra las filas de la cuenta que no son de esta sesión, salvo el dispositivo que pide el cambio
 * (`conservar`, su endpoint). Sin saber cuál es esta sesión no se borra nada. `false` si no se ha podido.
 */
export async function cortarAvisosDeOtrasSesiones(
  admin: AdminDeAvisos, p: { userId: string; sesionId: string | null; conservar?: unknown },
): Promise<boolean> {
  if (!p.sesionId) return false;
  try {
    let borrado = admin.from('push_subscription').delete().eq('user_id', p.userId)
      .or(`sesion_id.is.null,sesion_id.neq.${p.sesionId}`);
    if (typeof p.conservar === 'string' && p.conservar) borrado = borrado.neq('endpoint', p.conservar);
    return !(await borrado).error;
  } catch {
    return false;
  }
}
