import { NextRequest, NextResponse } from 'next/server';
import { verificarUsuarioSupabase } from '@/lib/auth-server';
import { socioAutenticado } from '@/lib/db/supabase-data-admin';
import { requireSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { respuestaPreflightWidget, conCorsWidget } from '@/lib/cors-widget';
import { paginaCerradaParaPeticion } from '@/lib/publico/pagina-cerrada-peticion';
import { apuntarseEnEspera, avisosDeEsperaActivos, MENSAJE_APUNTAR_ALUMNA, motivoDeApuntar } from '@/lib/cuotas/espera';

// Lista de espera de una MENSUALIDAD completa (ROOM 58). La alumna se apunta cuando la compra le devuelve «cuota
// completa». La socia sale SIEMPRE del JWT, nunca del body. Apuntarse no reserva plaza ni cobra nada: la base decide
// si hay hueco (TARIFA_CON_PLAZAS → «cómprala ahora») y es idempotente (apuntarse dos veces no duplica).
export async function OPTIONS(req: NextRequest) {
  return respuestaPreflightWidget(req);
}

export async function POST(req: NextRequest) {
  // Con los avisos reales apagados no se apunta a nadie: la lista prometería un aviso que no va a salir. Va ANTES de la
  // autenticación a propósito: no depende de quién pregunta y no revela nada del estudio.
  if (!avisosDeEsperaActivos()) {
    return conCorsWidget(req, NextResponse.json({ error: 'La lista de espera de cuotas todavía no está activa.', codigo: 'ESPERA_DESACTIVADA' }, { status: 409 }));
  }
  const limited = await enforceRateLimit(req, 'public-cuota-espera', { max: 20, windowSeconds: 60 });
  if (limited) return limited;

  const body = await req.json().catch(() => null) as { studioId?: string; planId?: string } | null;
  if (!body?.studioId || !body?.planId) {
    return conCorsWidget(req, NextResponse.json({ error: 'Faltan datos' }, { status: 400 }));
  }
  const user = await verificarUsuarioSupabase(req);
  if (!user) return conCorsWidget(req, NextResponse.json({ error: 'No autorizado' }, { status: 401 }));
  const socioId = await socioAutenticado(user.userId, body.studioId);
  if (!socioId) return conCorsWidget(req, NextResponse.json({ error: 'No autorizado' }, { status: 401 }));
  const cerrada = await paginaCerradaParaPeticion(req, body.studioId);
  if (cerrada) return conCorsWidget(req, cerrada);

  try {
    const r = await apuntarseEnEspera(requireSupabaseAdmin(), { studioId: body.studioId, planId: body.planId, socioId });
    return conCorsWidget(req, NextResponse.json({ ok: true, posicion: r.posicion, nueva: r.nueva }));
  } catch (err) {
    const motivo = motivoDeApuntar(err);
    if (motivo) return conCorsWidget(req, NextResponse.json({ error: MENSAJE_APUNTAR_ALUMNA[motivo], codigo: motivo }, { status: 409 }));
    return conCorsWidget(req, errorInterno('public/cuota-espera:POST', err, 'No se ha podido apuntarte a la lista.'));
  }
}
