// Reglas de «Usuarios y permisos». Puras: las usan la pantalla, las rutas y `node --test`.
//
// Una persona es su ficha de `instructores`. «Usuario» = tiene o puede tener acceso al panel;
// «instructora» = `da_clases`. Son independientes: una responsable de sede puede dar clases y
// una persona que da clases puede no tener usuario.

import { rolesQuePuedeAsignar } from '../permisos-reglas.ts';
import type { Rol } from '../types';

export type EstadoUsuario = 'ACTIVO' | 'PENDIENTE' | 'SIN_ACCESO' | 'DE_BAJA';

export const ETIQUETA_ESTADO_USUARIO: Record<EstadoUsuario, string> = {
  ACTIVO: 'Activo',
  PENDIENTE: 'Sin entrar',
  SIN_ACCESO: 'Sin acceso',
  DE_BAJA: 'De baja',
};

export function estadoDeUsuario(f: { activo: boolean; conCuenta: boolean; accesoBloqueado: boolean }): EstadoUsuario {
  if (!f.activo) return 'DE_BAJA';
  if (f.accesoBloqueado) return 'SIN_ACCESO';
  return f.conCuenta ? 'ACTIVO' : 'PENDIENTE';
}

export type VetoAcceso = 'SIN_PERMISO' | 'ES_TU_CUENTA' | 'ES_LA_PROPIETARIA';

export const MENSAJE_VETO_ACCESO: Record<VetoAcceso, string> = {
  SIN_PERMISO: 'No puedes cambiar el acceso de esta persona. Pídeselo al propietario.',
  ES_TU_CUENTA: 'No puedes quitarte el acceso a ti.',
  ES_LA_PROPIETARIA: 'Es la cuenta propietaria del estudio. Antes hay que transferir la propiedad.',
};

/** Quién puede quitar o devolver el acceso a quién. `null` = puede. */
export function vetoAcceso(a: { rolActor: Rol; rolFicha: Rol; esPropia: boolean; esDuena: boolean }): VetoAcceso | null {
  if (!rolesQuePuedeAsignar(a.rolActor).includes(a.rolFicha)) return 'SIN_PERMISO';
  if (a.esDuena) return 'ES_LA_PROPIETARIA';
  if (a.esPropia) return 'ES_TU_CUENTA';
  return null;
}

// ── Reautenticación ─────────────────────────────────────────────────────────
// `amr` (RFC 8176) lo firma GoTrue: cómo se autenticó ESTA sesión y cuándo. Renovar el token
// no añade entradas, así que una sesión robada de ayer no pasa. Solo cuentan la contraseña y el
// código de la app de autenticación: `oauth` (Google con la sesión abierta) se renueva sin
// escribir nada, y `otp` solo demuestra acceso al buzón. Con verificación en dos pasos
// activada tiene que ser el código; sin ella, la contraseña. Un factor recién activado no vale:
// quien tuviera una sesión abierta sin saber la contraseña podría darlo de alta él mismo.

export const MINUTOS_REAUTENTICACION = 10;
export const HORAS_FACTOR_RECIENTE = 24;

export function hayFactorReciente(factores: readonly { status?: string | null; created_at?: string | null }[] | null | undefined, ahoraMs: number): boolean {
  return (factores ?? []).some(f => f.status === 'verified'
    && !(ahoraMs - Date.parse(f.created_at ?? '') >= HORAS_FACTOR_RECIENTE * 3_600_000));
}

export function autenticadaHacePoco(amr: unknown, ahoraMs: number, conDosPasos = false, minutos = MINUTOS_REAUTENTICACION): boolean {
  if (!Array.isArray(amr)) return false;
  return amr.some(e => {
    if (typeof e !== 'object' || e === null) return false;
    const { method, timestamp } = e as { method?: unknown; timestamp?: unknown };
    if (typeof method !== 'string') return false;
    if (conDosPasos ? method !== 'totp' && method !== 'mfa/totp' : method !== 'password') return false;
    if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) return false;
    const edad = ahoraMs - timestamp * 1000;
    return edad >= -60_000 && edad <= minutos * 60_000;
  });
}
