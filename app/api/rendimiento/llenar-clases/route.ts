import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { bloqueoPorPlan } from '@/lib/decision/plan-servidor';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { clasesPorLlenar } from '@/lib/crecimiento/resumen-servidor';

export const dynamic = 'force-dynamic';

// Rendimiento · Oportunidades: todas las clases por llenar (el Resumen enseña las tres
// primeras). Solo lee; a quién invitar se decide clase a clase, en `[sesionId]`.
//
// Solo PROPIETARIO y con el plan que lo incluye, como el Centro de Control.
export async function GET(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (sesion.rol !== 'PROPIETARIO') return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
  const sinPlan = await bloqueoPorPlan(sesion.studioId);
  if (sinPlan) return sinPlan;
  const limited = await enforceRateLimit(req, 'rendimiento-llenar-clases-lista', { max: 30, windowSeconds: 60 }, sesion.studioId);
  if (limited) return limited;
  try {
    return NextResponse.json(await clasesPorLlenar(sesion.studioId, new Date()), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorInterno('rendimiento/llenar-clases:GET', err, 'No se han podido preparar las clases por llenar.');
  }
}
