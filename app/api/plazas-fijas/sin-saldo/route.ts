import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { puedeGestionarClientas } from '@/lib/permisos-reglas';
import { enforceRateLimit } from '@/lib/rate-limit';
import { saldoDeClaseFija } from '@/lib/db/clase-fija-saldo';

/** Qué fechas de la clase fija de una clienta esperan saldo. Solo lectura, del estudio de la sesión. */
export async function GET(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'plazas-fijas-sin-saldo', { max: 120, windowSeconds: 60 });
  if (limited) return limited;
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeGestionarClientas(sesion.rol)) return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
  const socioId = req.nextUrl.searchParams.get('socioId') ?? '';
  const salaIds = (req.nextUrl.searchParams.get('salas') ?? '').split(',').filter(Boolean).slice(0, 20);
  const admin = getSupabaseAdmin();
  if (!socioId || !admin) return NextResponse.json({ error: 'Petición no válida' }, { status: 400 });
  return NextResponse.json(await saldoDeClaseFija(admin, { studioId: sesion.studioId, socioId, salaIds }));
}
