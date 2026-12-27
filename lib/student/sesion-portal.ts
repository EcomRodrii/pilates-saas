// Credencial de la alumna para los pasos de la Clase fija: leerla, recuperarla y no repetirla.
//
// ⚠️ POR QUÉ EXISTE. `getSession()` de auth-js devuelve `session: null` (sin tirar nada) cuando el token de acceso ha
// caducado y la RENOVACIÓN falla, y guarda ese fallo 60 s por refresh token (`REFRESH_FAILURE_COOLDOWN_MS`), también si
// fue de red. Al volver la app del segundo plano en iOS la red tarda en despertar: la primera renovación falla, la sesión
// sigue guardada y válida, pero durante un minuto cada `getSession()` devuelve null → la petición sale sin
// `Authorization` → 401 → «Tu sesión ha caducado», y «Reintentar» solo vuelve a leer el mismo fallo guardado.
//
// Aquí se distingue «no hay sesión» de «hay sesión y no se pudo renovar», y para lo segundo se renueva con un cliente
// auxiliar (sin ese fallo guardado) que comparte almacenamiento con el principal. Sin imports de la app: se prueba suelto.

import { isAuthRetryableFetchError } from '@supabase/auth-js';

export interface RespuestaAuth { data: { session: { access_token: string } | null }; error: unknown }
export interface ClienteAuth { getSession(): Promise<RespuestaAuth>; refreshSession(): Promise<RespuestaAuth> }

export type Credencial =
  | { estado: 'lista'; token: string }
  /** Hay sesión guardada, pero la renovación falló por la red: se puede recuperar. */
  | { estado: 'recuperable' }
  /** No hay sesión (o el servidor ya rechazó su renovación): hay que entrar de nuevo. */
  | { estado: 'ninguna' };

export type ResultadoRecuperar = { ok: true; token: string } | { ok: false; motivo: 'sin-red' | 'ninguna' };

export interface DepsRecuperar {
  auth: ClienteAuth;
  auxiliar: () => ClienteAuth;
  enLinea: () => boolean;
  /** Espera a que vuelva la conexión; `false` si no vuelve a tiempo. */
  esperarRed: (ms: number) => Promise<boolean>;
}

export const ESPERA_RED_MS = 6000;

const esDeRed = (e: unknown) => isAuthRetryableFetchError(e);

/** Lo que hay ahora, sin forzar nada. Nunca lanza. */
export async function leerCredencial(auth: ClienteAuth): Promise<Credencial> {
  try {
    const { data, error } = await auth.getSession();
    if (data.session?.access_token) return { estado: 'lista', token: data.session.access_token };
    return error && esDeRed(error) ? { estado: 'recuperable' } : { estado: 'ninguna' };
  } catch (e) {
    return esDeRed(e) ? { estado: 'recuperable' } : { estado: 'ninguna' };
  }
}

async function recuperar(d: DepsRecuperar, forzar: boolean): Promise<ResultadoRecuperar> {
  if (!d.enLinea() && !(await d.esperarRed(ESPERA_RED_MS))) return { ok: false, motivo: 'sin-red' };
  if (!forzar) {
    const c = await leerCredencial(d.auth);
    if (c.estado === 'lista') return { ok: true, token: c.token };
    if (c.estado === 'ninguna') return { ok: false, motivo: 'ninguna' };
  }
  try {
    const { data, error } = await d.auxiliar().refreshSession();
    if (data.session?.access_token) return { ok: true, token: data.session.access_token };
    return { ok: false, motivo: error && esDeRed(error) ? 'sin-red' : 'ninguna' };
  } catch (e) {
    return { ok: false, motivo: esDeRed(e) ? 'sin-red' : 'ninguna' };
  }
}

// Una sola recuperación a la vez: dos llamadas a la vez (el «Reintentar», un segundo plano que vuelve…) comparten la
// misma renovación y no rotan dos veces el mismo refresh token.
let enCurso: { forzar: boolean; promesa: Promise<ResultadoRecuperar> } | null = null;

export function recuperarCredencial(d: DepsRecuperar, { forzar = false }: { forzar?: boolean } = {}): Promise<ResultadoRecuperar> {
  if (enCurso && (enCurso.forzar || !forzar)) return enCurso.promesa;
  const actual = { forzar, promesa: recuperar(d, forzar).finally(() => { if (enCurso === actual) enCurso = null; }) };
  enCurso = actual;
  return actual.promesa;
}

/** `getSession` sin sesión pero con un fallo pasajero: la sesión sigue guardada. Solo si no ha cambiado de cuenta. */
export function conservarALaEspera(error: unknown, enPantalla: string | null, enDispositivo: string | null): boolean {
  return !!error && esDeRed(error) && (enPantalla === null || enPantalla === enDispositivo);
}
