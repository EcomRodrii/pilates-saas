// Comprobante de que una clienta TENÍA plaza en una clase cancelada (SOLO SERVIDOR).
//
// El correo de cancelación solo sale para quien tiene plaza en la clase. Si el panel tuviera que enviar todos
// los correos antes de cancelar las reservas, una serie larga dejaría las reservas vivas y los bonos sin
// devolver mientras tanto (y para siempre, si se cierra la pestaña). El servidor hace la misma comprobación
// cuando la reserva aún está viva (`/api/clases/avisar-cancelada`) y la deja firmada; el correo puede salir
// después de cancelarla.
//
// Vale solo para ese estudio, esa clase y esa clienta, y caduca en una hora.
import { createHmac, timingSafeEqual } from 'node:crypto';

const VIGENCIA_MS = 60 * 60_000;

export interface PlazaAvisada { studioId: string; sesionId: string; socioId: string; reservaId: string }

function firma(carga: string): string {
  const secreto = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secreto) throw new Error('SUPABASE_SERVICE_ROLE_KEY no configurada');
  return createHmac('sha256', secreto).update(`comprobante-plaza:${carga}`).digest('base64url');
}

export function firmarPlaza(p: PlazaAvisada, ahora = Date.now()): string {
  const carga = Buffer.from(JSON.stringify([p.studioId, p.sesionId, p.socioId, p.reservaId, ahora + VIGENCIA_MS])).toString('base64url');
  return `${carga}.${firma(carga)}`;
}

/** La plaza que acredita, o `null` si falta, está caducada, manipulada o es de otro estudio o clase. */
export function comprobarPlaza(
  comprobante: unknown, de: { studioId: string; sesionId: string }, ahora = Date.now(),
): PlazaAvisada | null {
  if (typeof comprobante !== 'string') return null;
  const [carga, recibida, sobra] = comprobante.split('.');
  if (!carga || !recibida || sobra !== undefined) return null;
  const a = Buffer.from(recibida);
  const b = Buffer.from(firma(carga));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const [studioId, sesionId, socioId, reservaId, caduca] = JSON.parse(Buffer.from(carga, 'base64url').toString()) as [string, string, string, string, number];
  if (studioId !== de.studioId || sesionId !== de.sesionId || !(caduca > ahora)) return null;
  return { studioId, sesionId, socioId, reservaId };
}
