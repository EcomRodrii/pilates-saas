import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { bloqueoPanelCerrado } from '@/lib/billing/billing-guard';
import { capacidadesDe } from '@/lib/gestion/actor-reglas';
import { membresiasDelEstudio } from '@/lib/gestion/membresias-servidor';

// Tentare Manager: las tarifas del estudio. SOLO lectura, para el equipo (quien ve Membresías en el panel). Ponerlas o
// quitarlas de la venta va por la base con la sesión de cada quien, como en el panel.

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const sesion = await verificarSesionStaff(req);
    if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    if (!capacidadesDe(sesion.rol).equipo) return NextResponse.json({ error: 'No tienes permiso para esto' }, { status: 403 });
    const limited = await enforceRateLimit(req, 'gestion-membresias', { max: 40, windowSeconds: 60 }, sesion.userId);
    if (limited) return limited;
    const bloqueo = await bloqueoPanelCerrado(sesion.studioId);
    if (bloqueo) return bloqueo;
    // Con la sede de la que son: Manager no enseña las de una con el nombre de otra.
    return NextResponse.json({ studioId: sesion.studioId, membresias: await membresiasDelEstudio(sesion.studioId) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorInterno('gestion/membresias:POST', err, 'No hemos podido cargarlo. Vuelve a intentarlo.');
  }
}
