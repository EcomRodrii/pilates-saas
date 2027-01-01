// Acceso de quien ya es cliente del estudio (1-ene-2027): lo que no toca la base de datos. Lo importa también el navegador.
import { sugerirUniones, type FichaMinima } from './sugerir-union.ts';

/** El estudio tiene que confirmar la ficha: no se crea otra ni se deja pagar como nueva. */
export const CODIGO_SOLICITUD_PENDIENTE = 'SOLICITUD_PENDIENTE';
/** Antes de crear una ficha hay que saber si ya es cliente. */
export const CODIGO_DI_SI_ERES_CLIENTE = 'ELIGE_SI_ERES_CLIENTE';
export const MENSAJE_SOLICITUD_PENDIENTE = 'El estudio tiene que confirmar tu ficha. Podrás reservar en cuanto lo haga.';
export const MENSAJE_DI_SI_ERES_CLIENTE = 'Antes de seguir, dinos si ya eres cliente del estudio.';

export const CODIGO_CONDICIONES_CAMBIADAS = 'CONDICIONES_CAMBIADAS';
export const MENSAJE_CONDICIONES_CAMBIADAS = 'Las condiciones del estudio han cambiado. Léelas y acéptalas de nuevo.';

/** Solicitudes en espera por estudio. Lo impone la base (`pedir_ficha_clienta`, mismo número) a toda la que nace. */
export const TOPE_PENDIENTES = 300;
export const DIAS_INVITACION = 7;
/** Una solicitud sin contestar deja de valer. Es el mismo plazo que en la migración. */
export const DIAS_SOLICITUD = 30;

/** El token de una invitación: 256 bits en base64url (43 caracteres). Solo se guarda su hash. */
export const esToken = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{43}$/.test(v);

/** La tabla o la función aún no existen (migración sin aplicar): la función queda apagada. Cualquier otro error, no. */
export function sinMigracion(error: { code?: string | null } | null | undefined): boolean {
  return !!error && ['42P01', '42883', 'PGRST202', 'PGRST205'].includes(error.code ?? '');
}

export const limpio = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Últimas nueve cifras; menos de nueve no identifica a nadie. */
export function claveTelefono(v: string | null | undefined): string {
  const d = String(v ?? '').replace(/\D/g, '');
  return d.length >= 9 ? d.slice(-9) : '';
}

export type Coincidencia = 'invitacion' | 'telefono' | 'nombre' | 'nombre_de_pila' | null;
export interface FichaCandidata extends FichaMinima { telefono?: string | null }

/**
 * La ficha que se le PROPONE al estudio para una solicitud. Nunca vincula: la confirma una persona. El móvil y el nombre
 * los ha tecleado quien pide, así que solo sirven de pista; con dos candidatas no se propone ninguna.
 */
export function proponerFicha(
  s: { id: string; nombre: string; telefono?: string | null; socioId?: string | null },
  candidatas: readonly FichaCandidata[],
): { socioId: string | null; coincide: Coincidencia } {
  if (s.socioId && candidatas.some((c) => c.id === s.socioId)) return { socioId: s.socioId, coincide: 'invitacion' };
  const tel = claveTelefono(s.telefono);
  if (tel) {
    const porTelefono = candidatas.filter((c) => claveTelefono(c.telefono) === tel);
    if (porTelefono.length === 1) return { socioId: porTelefono[0].id, coincide: 'telefono' };
    if (porTelefono.length > 1) return { socioId: null, coincide: null };
  }
  const [u] = sugerirUniones([{ id: s.id, nombre: s.nombre }], candidatas);
  if (!u.destinoId) return { socioId: null, coincide: null };
  return { socioId: u.destinoId, coincide: u.seguridad === 'alta' ? 'nombre' : 'nombre_de_pila' };
}
