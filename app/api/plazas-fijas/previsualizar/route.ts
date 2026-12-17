import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { puedeGestionarCalendario, puedeGestionarClientas } from '@/lib/permisos-reglas';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { previsualizarClaseFija } from '@/lib/db/plazas-fijas-previsualizacion';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';

export const dynamic = 'force-dynamic';

// Recepción: qué fechas se reservarían al dar una clase fija a este cliente, cuáles no y por qué, ANTES de confirmar. Solo lee.
// Mismo permiso que dar la clase fija (`app/api/plazas-fijas`) y mismas reglas (`validarPlazaFijaDesdeSesion`): lo que aquí se
// enseña como imposible tampoco se podría guardar. El estudio sale de la sesión, nunca del body.
export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'plazas-fijas-previsualizar', { max: 60, windowSeconds: 60 });
  if (limited) return limited;

  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ ok: false, error: 'No autorizado' }, { status: 401 });
  if (!puedeGestionarClientas(sesion.rol) || !puedeGestionarCalendario(sesion.rol)) {
    return NextResponse.json({ ok: false, error: 'No tienes permiso para ver las clases fijas' }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as { socioId?: unknown; sesionId?: unknown; plazaId?: unknown } | null;
  const socioId = typeof body?.socioId === 'string' ? body.socioId : '';
  const sesionId = typeof body?.sesionId === 'string' ? body.sesionId : '';
  const plazaId = typeof body?.plazaId === 'string' && body.plazaId ? body.plazaId : undefined;
  if (!socioId || (!sesionId && !plazaId)) return NextResponse.json({ ok: false, error: 'Faltan la clase o el cliente' }, { status: 400 });

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ ok: false, error: 'Servidor no configurado' }, { status: 503 });

  try {
    const r = await previsualizarClaseFija(admin, { studioId: sesion.studioId, socioId, sesionId, plazaId, quien: 'RECEPCION' });
    return r.ok ? NextResponse.json(r) : NextResponse.json({ ok: false, error: r.error }, { status: r.status });
  } catch (err) {
    return errorInterno('plazas-fijas:previsualizar', err, 'No se ha podido calcular la vista previa.');
  }
}
