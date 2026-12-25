// Lo que se sabe de un código de descuento ANTES de pagar: vale, el servidor lo rechaza, o no se ha podido
// comprobar (sin red, límite de peticiones, servidor caído). El tercero NO es un «no vale»: el código sigue
// viajando con el pago y decide el servidor.

import { formatEuro } from '../utils.ts';

export type ComprobacionCodigo =
  | { ok: true; descuento: number }
  | { ok: false; motivo: string; sinRespuesta?: true };

export const CODIGO_SIN_COMPROBAR = 'No hemos podido comprobar el código ahora.';

/** Lee la respuesta de /api/public/validar-codigo-descuento. Solo un 200 con `ok: false` y motivo es un rechazo. */
export function leerComprobacion(status: number, cuerpo: unknown): ComprobacionCodigo {
  const c = cuerpo as { ok?: boolean; descuento?: number; motivo?: string } | null;
  if (status === 200 && c?.ok === true && typeof c.descuento === 'number') return { ok: true, descuento: c.descuento };
  if (status === 200 && c?.ok === false && c.motivo) return { ok: false, motivo: c.motivo };
  // 401/403 no hablan del código, pero su motivo («tu sesión ha caducado») sí le sirve a quien paga.
  const motivo = (status === 401 || status === 403) && c?.motivo ? c.motivo : CODIGO_SIN_COMPROBAR;
  return { ok: false, motivo, sinRespuesta: true };
}

/** El código que viaja con el pago: todos salvo el que el servidor ha rechazado expresamente. */
export function codigoQueViaja(codigo: string, dicho: { ok: boolean; sinRespuesta?: boolean } | null): string | null {
  if (dicho && !dicho.ok && !dicho.sinRespuesta) return null;
  return codigo.trim() || null;
}

/** ¿La pantalla enseñaba otro total del que se va a cobrar? Sin total enseñado no hay nada que comparar. */
export function totalHaCambiado(mostradoCentimos: unknown, totalCentimos: number): boolean {
  return mostradoCentimos != null && mostradoCentimos !== totalCentimos;
}

/** La tarjeta sigue cobrando lo que dice su botón: el total nuevo es solo de Bizum y se confirma pulsándolo otra vez. */
export function avisoTotalBizum(totalCentimos: number): string {
  return `Con Bizum el total es ${formatEuro(totalCentimos / 100)}. No se te ha cobrado nada: pulsa Bizum otra vez para confirmarlo.`;
}
