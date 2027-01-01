import { NextRequest, NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { verificarSesionStaff } from '@/lib/auth-server';
import { puedeGestionarClientas } from '@/lib/permisos-reglas';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { dbGetIntegracionConfig } from '@/lib/db/supabase-data-admin';
import { whatsappDelEstudio } from '@/lib/whatsapp-estudio';
import { controlesWhatsapp } from '@/lib/whatsapp-chat/interruptor';
import { leerContador, leerPausadas, reanudarPausadas, type RespuestaPausadas } from '@/lib/whatsapp-chat/pausadas-servidor';

// Conversaciones de WhatsApp que atiende una persona (y el cupo del mes). Solo personal del estudio de la sesión (`studioId` siempre de
// la sesión, nunca del cuerpo). Solo se enseña el contacto enmascarado: el número entero no sale del servidor.
// Qué se contesta, y qué pasa con la función apagada: lib/whatsapp-chat/pausadas-servidor.ts.

function responder(r: RespuestaPausadas) {
  if (r.fallo) Sentry.captureException(r.fallo.error, { tags: { area: 'whatsapp', paso: r.fallo.paso } });
  return NextResponse.json(r.body, { status: r.status });
}

export async function GET(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeGestionarClientas(sesion.rol)) return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'No disponible' }, { status: 503 });
  const r = await leerPausadas(admin, sesion.studioId, process.env.WHATSAPP_RESERVAS_ACTIVO);
  if (r.status === 200) {
    // Si el chat puede cobrar lo decide la plataforma (variable del servidor): el panel lo dice tal cual.
    r.body.pago = controlesWhatsapp(process.env, sesion.studioId).pago;
    // Sin contador no se inventa un cero: el panel lo dice.
    r.body.contador = await dbGetIntegracionConfig(sesion.studioId, 'WHATSAPP')
      .then((cfg) => leerContador(admin, sesion.studioId, process.env.WHATSAPP_RESERVAS_ACTIVO, whatsappDelEstudio(cfg)))
      .catch((e: unknown) => {
        Sentry.captureException(e, { tags: { area: 'whatsapp', paso: 'contador' } });
        return 'error';
      });
  }
  return responder(r);
}

export async function POST(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeGestionarClientas(sesion.rol)) return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'No disponible' }, { status: 503 });
  const cuerpo = (await req.json().catch(() => null)) as { id?: unknown; todas?: unknown } | null;
  return responder(await reanudarPausadas(admin, sesion.studioId, process.env.WHATSAPP_RESERVAS_ACTIVO, cuerpo));
}
