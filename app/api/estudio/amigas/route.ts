import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno, errorPeticion } from '@/lib/errores-servidor';
import { enforceRateLimit } from '@/lib/rate-limit';

// «Amigas en la app» (Configuración → Cómo me comunico). Solo la propietaria, y
// siempre sobre el estudio de su sesión.

export const dynamic = 'force-dynamic';

async function acceso(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return { error: NextResponse.json({ error: 'No autorizado' }, { status: 401 }) };
  if (sesion.rol !== 'PROPIETARIO') return { error: NextResponse.json({ error: 'Solo la propietaria puede cambiar esto' }, { status: 403 }) };
  const admin = getSupabaseAdmin();
  if (!admin) return { error: NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 }) };
  return { sesion, admin };
}

export async function GET(req: NextRequest) {
  const g = await acceso(req);
  if (g.error) return g.error;
  const { data, error } = await g.admin.from('studios').select('amigas_activas').eq('id', g.sesion.studioId).single();
  if (error) return errorInterno('estudio/amigas:GET', error, 'No se ha podido cargar.');
  return NextResponse.json({ activas: (data as { amigas_activas?: boolean }).amigas_activas !== false });
}

export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'estudio-amigas', { max: 20, windowSeconds: 60 });
  if (limited) return limited;
  const g = await acceso(req);
  if (g.error) return g.error;
  const body = (await req.json().catch(() => null)) as { activas?: unknown } | null;
  if (typeof body?.activas !== 'boolean') return errorPeticion('Faltan datos.');
  const { error } = await g.admin.from('studios').update({ amigas_activas: body.activas }).eq('id', g.sesion.studioId);
  if (error) return errorInterno('estudio/amigas:POST', error, 'No se ha podido guardar.');
  return NextResponse.json({ activas: body.activas });
}
