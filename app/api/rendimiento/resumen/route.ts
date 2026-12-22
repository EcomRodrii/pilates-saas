import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { bloqueoPorPlan } from '@/lib/decision/plan-servidor';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno, errorPeticion } from '@/lib/errores-servidor';
import { puedeGestionarPortalHome, puedeVerFinanzas } from '@/lib/permisos-reglas';
import { diasDelPeriodo } from '@/lib/crecimiento/resumen';
import { cifrasDelResumen } from '@/lib/crecimiento/resumen-servidor';

export const dynamic = 'force-dynamic';

// Rendimiento · Resumen: las cifras del periodo (`?dias=7|30|90`) y las reservas
// web por origen. Solo lee.
//
// Acceso mixto (21-dic-2026): Campañas y Atribución, propietario y gerencia sin
// plan; lo de «Llenar clases», solo propietario con el plan que lo incluye. Lo que
// no le toca llega a `null`, nunca a cero. El dinero, solo a quien ve finanzas.
export async function GET(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeGestionarPortalHome(sesion.rol)) return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
  const limited = await enforceRateLimit(req, 'rendimiento-resumen', { max: 30, windowSeconds: 60 }, sesion.studioId);
  if (limited) return limited;
  const dias = diasDelPeriodo(req.nextUrl.searchParams.get('dias'));
  if (dias === null) return errorPeticion('Elige 7, 30 o 90 días');
  try {
    let verOportunidades = false;
    if (sesion.rol === 'PROPIETARIO') {
      const sinPlan = await bloqueoPorPlan(sesion.studioId);
      // No saber el plan no es no tenerlo: se dice que ha fallado.
      if (sinPlan && sinPlan.status !== 403) return sinPlan;
      verOportunidades = !sinPlan;
    }
    const cifras = await cifrasDelResumen({
      studioId: sesion.studioId, dias, verDinero: puedeVerFinanzas(sesion.rol), verOportunidades, ahora: new Date(),
    });
    return NextResponse.json(cifras, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorInterno('rendimiento/resumen:GET', err, 'No se han podido preparar las cifras de Rendimiento.');
  }
}
