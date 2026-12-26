import { NextRequest, NextResponse } from 'next/server';
import { verificarUsuarioSupabase } from '@/lib/auth-server';
import { socioAutenticado } from '@/lib/db/supabase-data-admin';
import { cogerPlazaDesdeEspera, sesionDondeCogerPlaza } from '@/lib/lista-espera/coger-plaza';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { respuestaPreflightWidget, conCorsWidget } from '@/lib/cors-widget';
import { paginaCerradaParaPeticion } from '@/lib/publico/pagina-cerrada-peticion';
import { bloqueoPorFirmaDeReserva } from '@/lib/db/firma-acuerdos-admin';

// I-043: la alumna que espera pide coger la plaza libre (p. ej. quien tiene una clase suelta sin usar, que no sube sola).
// Mismo criterio de seguridad que `aceptar-oferta-espera`: el socioId sale del JWT verificado, nunca del body.
export async function OPTIONS(req: NextRequest) {
  return respuestaPreflightWidget(req);
}

export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'public-coger-plaza-espera', { max: 20, windowSeconds: 60 });
  if (limited) return limited;

  const body = await req.json().catch(() => null) as { studioId?: string; reservaId?: string; consultar?: boolean } | null;
  if (!body?.studioId || !body?.reservaId) {
    return conCorsWidget(req, NextResponse.json({ error: 'Faltan datos' }, { status: 400 }));
  }

  const user = await verificarUsuarioSupabase(req);
  if (!user) return conCorsWidget(req, NextResponse.json({ error: 'No autorizado' }, { status: 401 }));
  const socioId = await socioAutenticado(user.userId, body.studioId);
  if (!socioId) return conCorsWidget(req, NextResponse.json({ error: 'No autorizado' }, { status: 401 }));
  // Coger la plaza la CONFIRMA: con la página oculta, desde fuera no.
  const cerrada = await paginaCerradaParaPeticion(req, body.studioId);
  if (cerrada) return conCorsWidget(req, cerrada);
  const sinFirma = await bloqueoPorFirmaDeReserva(body.studioId, socioId, body.reservaId);
  if (sinFirma) return conCorsWidget(req, sinFirma);

  try {
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Service role no configurada');
    // Solo mirar (para enseñar o no el botón): no toca la cola.
    if (body.consultar) {
      const puede = !!await sesionDondeCogerPlaza(admin, { studioId: body.studioId, reservaId: body.reservaId, socioId });
      return conCorsWidget(req, NextResponse.json({ puede }));
    }
    const r = await cogerPlazaDesdeEspera(admin, { studioId: body.studioId, reservaId: body.reservaId, socioId });
    if (!r.ok) return conCorsWidget(req, NextResponse.json({ error: r.error }, { status: 400 }));
    return conCorsWidget(req, NextResponse.json(r));
  } catch (err) {
    return conCorsWidget(req, errorInterno('public/coger-plaza-espera:POST', err, 'No se ha podido coger la plaza.'));
  }
}
