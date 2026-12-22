// `flow_token` firmado de un Flow de reservas: lo genera el servidor al ENVIAR el Flow a una alumna y solo él lo acepta de vuelta.
// Lleva estudio + contacto + caducidad y una firma HMAC: el Flow no puede pedir clases de otro estudio ni de otra persona. PURO.
import { createHmac, timingSafeEqual } from 'node:crypto';

export interface DatosFlowToken { studioId: string; contactoRef: string; expiraMs: number }

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const firma = (secreto: string, payload: string) => createHmac('sha256', secreto).update(`flow:${payload}`).digest('base64url');

export function crearFlowToken(secreto: string, d: DatosFlowToken): string {
  const payload = b64(JSON.stringify([d.studioId, d.contactoRef, d.expiraMs]));
  return `${payload}.${firma(secreto, payload)}`;
}

/** null si no es válido, no es nuestro o caducó. */
export function leerFlowToken(secreto: string, token: unknown, ahoraMs: number): DatosFlowToken | null {
  if (typeof token !== 'string' || token.length > 600 || !secreto) return null;
  const [payload, f, ...resto] = token.split('.');
  if (!payload || !f || resto.length) return null;
  const esperada = Buffer.from(firma(secreto, payload));
  const recibida = Buffer.from(f);
  if (esperada.length !== recibida.length || !timingSafeEqual(esperada, recibida)) return null;
  try {
    const [studioId, contactoRef, expiraMs] = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as [unknown, unknown, unknown];
    if (typeof studioId !== 'string' || typeof contactoRef !== 'string' || typeof expiraMs !== 'number') return null;
    if (expiraMs <= ahoraMs) return null;
    return { studioId, contactoRef, expiraMs };
  } catch { return null; }
}
