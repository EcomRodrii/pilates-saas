// El código del enlace/QR «añádeme». Firmado y sin tabla: dice quién lo
// comparte y en qué estudio, y caduca. Abrirlo solo permite PEDIR amistad:
// quien lo compartió sigue teniendo que aceptar (un enlace se reenvía).

import { createHmac, timingSafeEqual } from 'node:crypto';

export const DIAS_ENLACE = 30;

function secreto(): string {
  const s = process.env.SUSTITUCION_TOKEN_SECRET || process.env.OAUTH_STATE_SECRET;
  if (!s) throw new Error('Falta SUSTITUCION_TOKEN_SECRET (u OAUTH_STATE_SECRET)');
  return s;
}

const firma = (cuerpo: string) => createHmac('sha256', secreto()).update(`amiga.${cuerpo}`).digest('base64url');

export function firmarEnlaceAmiga(studioId: string, socioId: string, ahora = Date.now()): string {
  const cuerpo = Buffer.from(JSON.stringify({ e: studioId, s: socioId, x: ahora + DIAS_ENLACE * 86_400_000 })).toString('base64url');
  return `${cuerpo}.${firma(cuerpo)}`;
}

export function leerEnlaceAmiga(codigo: string, studioId: string, ahora = Date.now()): string | null {
  const [cuerpo, dada, sobra] = codigo.split('.');
  if (!cuerpo || !dada || sobra !== undefined) return null;
  const esperada = Buffer.from(firma(cuerpo));
  const recibida = Buffer.from(dada);
  if (esperada.length !== recibida.length || !timingSafeEqual(esperada, recibida)) return null;
  try {
    const p = JSON.parse(Buffer.from(cuerpo, 'base64url').toString('utf8')) as { e?: unknown; s?: unknown; x?: unknown };
    if (p.e !== studioId || typeof p.s !== 'string' || typeof p.x !== 'number' || p.x < ahora) return null;
    return p.s;
  } catch {
    return null;
  }
}
