import { NextRequest, NextResponse } from 'next/server';
import { verificarUsuarioSupabase } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { socioAutenticado } from '@/lib/db/supabase-data-admin';
import { leerEstadoFirma, registrarFirmaAcuerdos } from '@/lib/db/firma-acuerdos-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';

// Los acuerdos que la alumna firma con el dedo antes de reservar, si el estudio lo pide.
//
// SEGURIDAD: sesión real (JWT) y la socia sale de ese token cruzado con el estudio (`socioAutenticado`),
// NUNCA del cuerpo. La fecha, la versión del texto y la huella de IP las fija el servidor.

export const dynamic = 'force-dynamic';

async function resolver(req: NextRequest, studioId: string) {
  const user = await verificarUsuarioSupabase(req);
  if (!user) return null;
  return socioAutenticado(user.userId, studioId);
}

export async function GET(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'public-firma-acuerdos-leer', { max: 60, windowSeconds: 60 });
  if (limited) return limited;
  const studioId = req.nextUrl.searchParams.get('studioId') ?? '';
  const sesionId = req.nextUrl.searchParams.get('sesionId') || null;
  if (!studioId) return NextResponse.json({ error: 'Faltan datos' }, { status: 400 });
  const socioId = await resolver(req, studioId);
  if (!socioId) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  try {
    return NextResponse.json(await leerEstadoFirma(admin, studioId, socioId, sesionId));
  } catch (err) {
    return errorInterno('public/firma-acuerdos:GET', err, 'No hemos podido cargar los acuerdos.');
  }
}

export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'public-firma-acuerdos', { max: 10, windowSeconds: 60 });
  if (limited) return limited;
  const body = await req.json().catch(() => null) as
    { studioId?: string; sesionId?: string | null; trazo?: unknown; hash?: unknown; plantillaId?: string | null } | null;
  const studioId = body?.studioId ?? '';
  if (!studioId) return NextResponse.json({ error: 'Faltan datos' }, { status: 400 });
  const socioId = await resolver(req, studioId);
  if (!socioId) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  try {
    const r = await registrarFirmaAcuerdos(admin, req, {
      studioId, socioId, sesionId: typeof body?.sesionId === 'string' ? body.sesionId : null,
      trazo: body?.trazo, hashVisto: body?.hash,
      plantillaId: typeof body?.plantillaId === 'string' ? body.plantillaId : null,
    });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json(r.estado);
  } catch (err) {
    return errorInterno('public/firma-acuerdos:POST', err, 'No hemos podido registrar tu firma. Inténtalo de nuevo.');
  }
}
