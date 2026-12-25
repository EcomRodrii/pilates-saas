import { NextRequest, NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { verificarSesionStaff } from '@/lib/auth-server';
import { puedeGestionarClientas } from '@/lib/permisos-reglas';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { leerPausadas, reanudarPausadas, type RespuestaPausadas } from '@/lib/whatsapp-chat/pausadas-servidor';

// Conversaciones de WhatsApp pausadas por «Hablar con el estudio». Solo personal del estudio de la sesión (`studioId` siempre de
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
  return responder(await leerPausadas(admin, sesion.studioId, process.env.WHATSAPP_RESERVAS_ACTIVO));
}

export async function POST(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeGestionarClientas(sesion.rol)) return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'No disponible' }, { status: 503 });
  const cuerpo = (await req.json().catch(() => null)) as { n?: unknown; todas?: unknown } | null;
  return responder(await reanudarPausadas(admin, sesion.studioId, process.env.WHATSAPP_RESERVAS_ACTIVO, cuerpo));
}
