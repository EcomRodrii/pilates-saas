import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { verificarUsuarioSupabase } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { secretoRateLimit } from '@/lib/rate-limit-core';
import * as Sentry from '@sentry/nextjs';
import { cerrarOtrasSesiones } from '@/lib/cuenta/contrasena-gotrue';
import { cortarAvisosDeOtrasSesiones, type AdminDeAvisos } from '@/lib/cuenta/avisos-otras-sesiones';
import { sesionDelToken } from '@/lib/auth/dispositivo-confianza-reglas';

export const SIN_CACHE = { 'Cache-Control': 'no-store' };
export const responder = (cuerpo: unknown, status = 200) => NextResponse.json(cuerpo, { status, headers: SIN_CACHE });

/**
 * La cuenta que pide el cambio, por la puerta común (`verificarUsuarioSupabase`): sesión válida y, si tiene
 * verificación en dos pasos, hecha. El email al que va el código es SIEMPRE el de `getUser`, nunca uno del cuerpo.
 */
export async function cuentaParaCambio(req: NextRequest): Promise<
  | { ok: true; userId: string; email: string; token: string; admin: SupabaseClient; secreto: string }
  | { ok: false; respuesta: NextResponse }
> {
  const u = await verificarUsuarioSupabase(req);
  // El token ya lo ha validado la puerta; hace falta para cerrar las demás sesiones al cambiar contraseña o email.
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
  if (!u || !token) return { ok: false, respuesta: responder({ error: 'No autorizado' }, 401) };
  const admin = getSupabaseAdmin();
  // Sin secreto no se guarda un código que no se pueda sacar de un volcado.
  const secreto = secretoRateLimit(process.env);
  if (!admin || !secreto) return { ok: false, respuesta: responder({ error: 'Ahora mismo no se puede. Inténtalo más tarde.' }, 503) };
  return { ok: true, userId: u.userId, email: u.email.toLowerCase(), token, admin, secreto };
}

type CambioHecho = { admin: SupabaseClient; token: string; userId: string };

const avisar = (que: 'email' | 'contrasena', userId: string, fallo: string) => Sentry.captureMessage(`[cambio-acceso] ${fallo}`, {
  level: 'error', tags: { area: 'cuenta' }, extra: { userId, que },
});

/** Los demás dispositivos dejan de recibir avisos; `conservar` es el endpoint del que pide el cambio. */
export async function cortarAvisosDeLosDemas(c: CambioHecho, que: 'email' | 'contrasena', conservar: unknown): Promise<boolean> {
  const ok = await cortarAvisosDeOtrasSesiones(c.admin as unknown as AdminDeAvisos, { userId: c.userId, sesionId: sesionDelToken(c.token), conservar });
  if (!ok) avisar(que, c.userId, 'no se han podido cortar los avisos de los demás dispositivos');
  return ok;
}

/**
 * Tras cambiar el acceso: quien tuviera otra sesión abierta, fuera, y sin avisos; esta sigue.
 * `false` si algo no se ha podido (queda en Sentry), para no decir que se hizo.
 */
export async function echarOtrasSesiones(c: CambioHecho, que: 'email' | 'contrasena', conservar: unknown): Promise<boolean> {
  const cerradas = await cerrarOtrasSesiones(c.admin, c.token);
  if (!cerradas) avisar(que, c.userId, 'no se han podido cerrar las demás sesiones');
  const sinAvisos = await cortarAvisosDeLosDemas(c, que, conservar);
  return cerradas && sinAvisos;
}
