import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { bloqueoPorPlan } from '@/lib/decision/plan-servidor';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { oportunidadesDelResumen } from '@/lib/crecimiento/resumen-servidor';

export const dynamic = 'force-dynamic';

// Rendimiento · Resumen: las clases por llenar y lo que ha hecho Autopilot este mes.
// Va aparte de las cifras porque no depende del periodo y tiene otra puerta: solo
// PROPIETARIO y con el plan que lo incluye, como el Centro de Control. Solo lee.
export async function GET(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (sesion.rol !== 'PROPIETARIO') return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
  const sinPlan = await bloqueoPorPlan(sesion.studioId);
  if (sinPlan) return sinPlan;
  const limited = await enforceRateLimit(req, 'rendimiento-resumen-oportunidades', { max: 30, windowSeconds: 60 }, sesion.studioId);
  if (limited) return limited;
  try {
    return NextResponse.json(await oportunidadesDelResumen(sesion.studioId, new Date()), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorInterno('rendimiento/resumen/oportunidades:GET', err, 'No se han podido preparar las clases por llenar.');
  }
}
