import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { usuarioConToken, pasoDeLaSesion } from '@/lib/auth-server';
import { CODIGO_SEGUNDO_PASO } from '@/lib/auth/doble-factor-reglas';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { secretoRateLimit } from '@/lib/rate-limit-core';

export const SIN_CACHE = { 'Cache-Control': 'no-store' };
export const responder = (cuerpo: unknown, status = 200) => NextResponse.json(cuerpo, { status, headers: SIN_CACHE });

/**
 * La cuenta que pide el cambio, solo desde su sesión (el token) y con el segundo paso hecho si lo tiene.
 * El email al que va el código es SIEMPRE el de `getUser`, nunca uno del cuerpo.
 */
export async function cuentaParaCambio(req: NextRequest): Promise<
  | { ok: true; userId: string; email: string; token: string; admin: SupabaseClient; secreto: string }
  | { ok: false; respuesta: NextResponse }
> {
  const r = await usuarioConToken(req);
  if (!r?.user.email) return { ok: false, respuesta: responder({ error: 'No autorizado' }, 401) };
  if ((await pasoDeLaSesion(r.token, r.user)) === 'doble_factor') {
    return { ok: false, respuesta: responder({ error: CODIGO_SEGUNDO_PASO }, 403) };
  }
  const admin = getSupabaseAdmin();
  // Sin secreto no se guarda un código que no se pueda sacar de un volcado.
  const secreto = secretoRateLimit(process.env);
  if (!admin || !secreto) return { ok: false, respuesta: responder({ error: 'Ahora mismo no se puede. Inténtalo más tarde.' }, 503) };
  return { ok: true, userId: r.user.id, email: r.user.email.toLowerCase(), token: r.token, admin, secreto };
}
