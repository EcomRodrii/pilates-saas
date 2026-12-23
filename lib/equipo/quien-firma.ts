import { nombreDeCuenta } from '../nativo/nombre-apple.ts';
import type { SesionStaff } from '../auth/sesion-staff-reglas.ts';

type LectorDeCuentas = {
  auth: { admin: { getUserById(id: string): Promise<{ data: { user: { user_metadata?: Record<string, unknown> } | null } }> } };
};

const limpio = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);

/**
 * El nombre de la PERSONA que escribe al equipo, para los correos («Carmen te ha invitado a…»).
 *
 * La propietaria que da clases tiene ficha, y `sesion.nombre` es el suyo. La que no la tiene lleva ahí
 * el nombre del estudio, así que el asunto decía «Casa Pilates te ha invitado a Casa Pilates»: para ella
 * se usa el de su cuenta. `null` si no lo ha puesto (o no se puede leer): el correo se redacta sin
 * nombre, nunca deja de salir.
 */
export async function quienFirma(
  admin: LectorDeCuentas, sesion: Pick<SesionStaff, 'userId' | 'rol' | 'nombre'>, estudioNombre: string | null | undefined,
): Promise<string | null> {
  if (sesion.rol !== 'PROPIETARIO') return sesion.nombre;
  const estudio = limpio(estudioNombre).toLowerCase();
  // «Estudio» y «Equipo» son los respaldos de `sesion-staff-reglas` cuando no hay nombre que poner.
  const dePersona = (n: string | null | undefined) =>
    limpio(n) && ![estudio, 'estudio', 'equipo'].includes(limpio(n).toLowerCase()) ? limpio(n) : null;
  // Sin el nombre del estudio no se puede saber si el de la sesión es de una persona.
  const deSuFicha = estudio ? dePersona(sesion.nombre) : null;
  if (deSuFicha) return deSuFicha;
  const cuenta = await admin.auth.admin.getUserById(sesion.userId).catch(() => null);
  return dePersona(nombreDeCuenta(cuenta?.data.user?.user_metadata));
}
