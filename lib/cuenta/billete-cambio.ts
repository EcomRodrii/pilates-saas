// Cuando GoTrue pide algo más (su código o el segundo paso), el código de Tentare ya está gastado. Este
// billete firmado dice «esta sesión ya lo demostró», 10 minutos, sin guardar nada. No sustituye a la
// comprobación de GoTrue: solo evita pedir otra vez el nuestro. Sin imports de la app: va a `node --test`.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const MINUTOS_BILLETE = 10;
export type DeQuien = { userId: string; email: string; sesionId: string | null };

const firma = (q: DeQuien, caduca: number, secreto: string) =>
  createHmac('sha256', secreto).update(`cambio-contrasena|${q.userId}|${q.email}|${q.sesionId}|${caduca}`).digest('hex');

export function firmarBillete(q: DeQuien, secreto: string, ahora = Date.now()): string {
  const caduca = ahora + MINUTOS_BILLETE * 60_000;
  return `${caduca}.${firma(q, caduca, secreto)}`;
}

export function billeteValido(billete: unknown, q: DeQuien, secreto: string, ahora = Date.now()): boolean {
  if (typeof billete !== 'string' || !q.sesionId) return false;
  const [caduca, hmac] = billete.split('.');
  const n = Number(caduca);
  if (!hmac || !Number.isFinite(n) || n <= ahora) return false;
  const esperado = Buffer.from(firma(q, n, secreto));
  const dado = Buffer.from(hmac);
  return dado.length === esperado.length && timingSafeEqual(dado, esperado);
}
