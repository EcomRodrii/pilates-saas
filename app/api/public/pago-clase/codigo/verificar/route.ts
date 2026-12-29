import { NextRequest, NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { enforceRateLimit } from '@/lib/rate-limit';
import { secretoRateLimit } from '@/lib/rate-limit-core';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { comprobarCodigoDePago } from '@/lib/billing/codigo-pago-clase';
import { leerPagoConCorreo } from '@/lib/billing/codigo-pago-clase-peticion';

// Comprueba el código para seguir con un pago de clase ya empezado y da el billete que lo demuestra (`billeteDeCorreo`, diez
// minutos, solo para esa clase y ese correo). No abre sesión, no dice cómo va el pago y no lo toca: eso lo decide el cobro, que
// lo mira antes en Stripe. Un solo «no» para todo, para no contar si había código, si caducó o si ya se usó.
const NO_VALE = 'Ese código no vale o ha caducado. Revisa el último correo que te haya llegado, o pide otro.';
const SIN_SERVICIO = 'No hemos podido comprobar el código. Inténtalo de nuevo en un momento.';
const RETO = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const responder = (cuerpo: object, status = 200) => NextResponse.json(cuerpo, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(req: NextRequest) {
  // Los intentos de cada código los cuenta la base de datos (cinco); esto frena a quien prueba muchos.
  const limitado = await enforceRateLimit(req, 'pago-clase-codigo-verificar', { max: 20, windowSeconds: 900 });
  if (limitado) return limitado;

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const pago = leerPagoConCorreo(body);
  const reto = typeof body?.reto === 'string' && RETO.test(body.reto) ? body.reto : null;
  if (!pago || !reto) return responder({ error: NO_VALE, codigo: 'INVALIDO' }, 400);

  const admin = getSupabaseAdmin();
  const secreto = secretoRateLimit(process.env);
  if (!admin || !secreto) return responder({ error: SIN_SERVICIO }, 503);
  try {
    const billete = await comprobarCodigoDePago(admin, { ...pago, reto, codigo: body?.codigo, secreto });
    return billete ? responder({ ok: true, billete }) : responder({ error: NO_VALE, codigo: 'INVALIDO' }, 400);
  } catch (e) {
    Sentry.captureException(e, { level: 'warning', tags: { modulo: 'pago-clase-codigo' }, extra: { studioId: pago.studioId } });
    return responder({ error: SIN_SERVICIO }, 503);
  }
}
