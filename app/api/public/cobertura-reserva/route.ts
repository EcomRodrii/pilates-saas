import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit, rateLimit } from '@/lib/rate-limit';
import { retryAfterSeconds, tooManyRequestsResponse } from '@/lib/rate-limit-core';
import { usuarioSupabaseConPaso } from '@/lib/auth-server';
import { CODIGO_SEGUNDO_PASO } from '@/lib/auth/doble-factor-reglas';
import { previsualizarReservaPublica, socioAutenticado } from '@/lib/db/supabase-data-admin';
import { paginaCerradaParaPeticion } from '@/lib/publico/pagina-cerrada-peticion';
import { errorInterno } from '@/lib/errores-servidor';
import { respuestaPreflightWidget, conCorsWidget } from '@/lib/cors-widget';

// Cómo se pagaría UNA clase si confirmara ahora, o por qué no puede. SOLO LECTURA: no reserva, no gasta, no cobra.
// Quién es sale de la sesión, nunca del cuerpo. La decisión de verdad la toma `reservar_plaza` al confirmar.

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

// CORS: el widget incrustado la llama desde el dominio del estudio. Quién es sigue saliendo del token.
export async function OPTIONS(req: NextRequest) {
  return respuestaPreflightWidget(req);
}

export async function POST(req: NextRequest) {
  const r = await responder(req);
  return conCorsWidget(req, new NextResponse(r.body, r));
}

async function responder(req: NextRequest): Promise<Response> {
  const limited = await enforceRateLimit(req, 'cobertura-reserva', { max: 60, windowSeconds: 60 });
  if (limited) return limited;

  const body = await req.json().catch(() => null) as { studioId?: string; sesionId?: string } | null;
  if (!body?.studioId || !body.sesionId) return json({ error: 'Falta la clase' }, 400);
  const { studioId, sesionId } = body;

  const r = await usuarioSupabaseConPaso(req);
  if (!r) return json({ error: 'Tu sesión ha caducado. Vuelve a entrar.' }, 401);
  if (r.paso === 'doble_factor') return json({ error: 'Falta el segundo paso de la verificación', codigo: CODIGO_SEGUNDO_PASO }, 401);
  const socioId = await socioAutenticado(r.usuario.userId, studioId);
  if (!socioId) return json({ error: 'No autorizado' }, 403);
  const porSocia = { max: 30, windowSeconds: 60 };
  const lim = await rateLimit(`cobertura-reserva-socia:${socioId}`, porSocia);
  if (!lim.allowed) return tooManyRequestsResponse(retryAfterSeconds(lim.resetAt, porSocia.windowSeconds));

  const cerrada = await paginaCerradaParaPeticion(req, studioId);
  if (cerrada) return cerrada;

  const admin = getSupabaseAdmin();
  if (!admin) return json({ error: 'Servidor no configurado' }, 503);

  try {
    return json(await previsualizarReservaPublica(admin, { studioId, sesionId, socioId }));
  } catch (err) {
    return errorInterno('public/cobertura-reserva:POST', err, 'No hemos podido comprobar la clase.');
  }
}
