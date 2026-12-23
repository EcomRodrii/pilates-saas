import { nombreDeCuenta } from '../nativo/nombre-apple.ts';
import type { SesionStaff } from '../auth/sesion-staff-reglas.ts';

type LectorDeCuentas = {
  auth: { admin: { getUserById(id: string): Promise<{ data: { user: { user_metadata?: Record<string, unknown> } | null } }> } };
};

/**
 * El nombre de la PERSONA que escribe al equipo, para los correos («Carmen te ha invitado a…»).
 *
 * `sesion.nombre` no sirve para la propietaria: no suele tener ficha de equipo y ahí va el nombre del
 * estudio, así que el asunto decía «Casa Pilates te ha invitado a Casa Pilates». El suyo está en su cuenta.
 * `null` si no lo ha puesto (o no se puede leer): el correo se redacta sin nombre, nunca deja de salir.
 */
export async function quienFirma(
  admin: LectorDeCuentas, sesion: Pick<SesionStaff, 'userId' | 'rol' | 'nombre'>,
): Promise<string | null> {
  if (sesion.rol !== 'PROPIETARIO') return sesion.nombre;
  const cuenta = await admin.auth.admin.getUserById(sesion.userId).catch(() => null);
  const nombre = nombreDeCuenta(cuenta?.data.user?.user_metadata)?.replace(/\s+/g, ' ').slice(0, 80) ?? null;
  return nombre === sesion.nombre ? null : nombre;
}
