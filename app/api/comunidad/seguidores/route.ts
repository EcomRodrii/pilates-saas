import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { puedeModerarComunidad } from '@/lib/permisos-reglas';
import { errorInterno } from '@/lib/errores-servidor';

export const dynamic = 'force-dynamic';

// Cuántas cuentas siguen a este estudio en la app. SOLO el número: nunca quiénes son.
export async function GET(req: NextRequest) {
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeModerarComunidad(sesion.rol)) return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
  const { count, error } = await admin.from('estudios_seguidos').select('studio_id', { count: 'exact', head: true }).eq('studio_id', sesion.studioId);
  if (error) return errorInterno('comunidad/seguidores:GET', error, 'No se ha podido contar.');
  return NextResponse.json({ total: count ?? 0 }, { headers: { 'Cache-Control': 'no-store' } });
}
