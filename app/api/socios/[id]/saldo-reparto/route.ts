import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { puedeGestionarClientas } from '@/lib/permisos-reglas';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { leerRepartoDeSocia } from '@/lib/student/mis-bonos-servidor';

// El saldo por actividad de una clienta, para su ficha. Solo LECTURA. Con service-role porque `saldo_cuota_reparto` no
// se concede a `authenticated`: el estudio sale de la sesión (nunca del cliente) y todo se filtra por él.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeGestionarClientas(sesion.rol)) {
    return NextResponse.json({ error: 'No tienes permiso para ver este saldo.' }, { status: 403 });
  }
  const limited = await enforceRateLimit(req, 'socios-saldo-reparto', { max: 60, windowSeconds: 60 }, sesion.studioId);
  if (limited) return limited;

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  try {
    const { id: socioId } = await params;
    const cuotas = await leerRepartoDeSocia(admin, { studioId: sesion.studioId, socioId });
    return NextResponse.json({ cuotas }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (e) {
    return errorInterno('socios/saldo-reparto:GET', e, 'No hemos podido contar sus sesiones.');
  }
}
