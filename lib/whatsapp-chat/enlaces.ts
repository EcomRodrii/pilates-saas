// Tokens y enlaces del chat de WhatsApp: vinculación de un solo uso y pago ligado a una alumna, clase y tarifa.
// El token va en la URL; en la base solo se guarda su hash (quien lea la tabla no puede usar un enlace vivo).
import { createHash, randomBytes } from 'node:crypto';

export const MINUTOS_VINCULACION = 30;
/** El enlace de pago caduca antes que la clase se cierre; nunca dura más que esto. */
export const MINUTOS_ENLACE_PAGO = 30;

export function nuevoToken(): string {
  return randomBytes(32).toString('base64url');
}
export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');
/** Lo que llega en una URL: 43 caracteres base64url. Cualquier otra cosa ni se consulta. */
export const TOKEN_VALIDO = /^[A-Za-z0-9_-]{43}$/;

/**
 * El enlace de vinculación va atado al número que lo pidió: la segunda mitad es la huella de la primera con ese teléfono, y en
 * la base se guarda el hash del token entero, así que no se puede cambiar. Sin teléfono, la huella no casa con nadie.
 */
const huellaNumero = (azar: string, telefono: string): string => createHash('sha256').update(`${azar}|${telefono}`).digest('base64url');
export function tokenVinculacion(telefono: string | null): string {
  const azar = nuevoToken();
  return azar + (telefono ? huellaNumero(azar, telefono) : nuevoToken());
}
export const TOKEN_VINCULACION_VALIDO = /^[A-Za-z0-9_-]{86}$/;
/** ¿Pidió este enlace ese número? `telefono` en E.164, el mismo formato con el que se generó. */
export const pedidoDesde = (token: string, telefono: string | null): boolean =>
  !!telefono && token.slice(43) === huellaNumero(token.slice(0, 43), telefono);

export function expiraEn(ahoraMs: number, minutos: number, tope?: number): Date {
  const t = ahoraMs + minutos * 60_000;
  return new Date(tope !== undefined ? Math.min(t, tope) : t);
}

export const rutaVincular = (token: string) => `/whatsapp/vincular/${token}`;
export const rutaPagar = (token: string) => `/whatsapp/pagar/${token}`;

export const euros = (centimos: number): string =>
  new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(centimos / 100);

/** «hasta las 18:45» en la hora del estudio. */
export function horaCorta(d: Date): string {
  return new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}

/** ¿Ya pasó este instante ISO? Fuera de los componentes para que su render no llame a Date.now. */
export function yaPaso(iso: string): boolean {
  return new Date(iso).getTime() <= Date.now();
}

/**
 * Huella del destino de un mensaje para conciliar envíos inciertos: sha256 de los dígitos del teléfono (`+34…` o `34…`, igual que
 * el `recipient_id` de los estados de Meta). Un BSUID no tiene número: se huella tal cual con su prefijo. Nunca se guarda el número.
 */
export function hashDestino(destino: string): string {
  const d = destino.startsWith('bsuid:') ? destino.trim().toLowerCase() : destino.replace(/\D/g, '');
  return createHash('sha256').update(d).digest('hex');
}
