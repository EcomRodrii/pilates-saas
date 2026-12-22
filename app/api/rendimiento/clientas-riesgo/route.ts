import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { bloqueoPorPlan } from '@/lib/decision/plan-servidor';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { clientasEnRiesgo } from '@/lib/crecimiento/clientas-riesgo-servidor';

export const dynamic = 'force-dynamic';

// Rendimiento · Clientas en riesgo (lib/crecimiento/clientas-riesgo.ts): quién ha
// dejado de venir o viene mucho menos, con su «¿Por qué?». Solo lee.
//
// Solo PROPIETARIO y con el plan que lo incluye, como el Centro de Control. El
// estudio sale SIEMPRE de la sesión: las lecturas van con service-role.
export async function GET(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (sesion.rol !== 'PROPIETARIO') return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
  const sinPlan = await bloqueoPorPlan(sesion.studioId);
  if (sinPlan) return sinPlan;
  const limited = await enforceRateLimit(req, 'rendimiento-clientas-riesgo', { max: 30, windowSeconds: 60 }, sesion.studioId);
  if (limited) return limited;
  try {
    return NextResponse.json(await clientasEnRiesgo(sesion.studioId, new Date()), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorInterno('rendimiento/clientas-riesgo:GET', err, 'No se ha podido preparar la lista de clientes en riesgo.');
  }
}
