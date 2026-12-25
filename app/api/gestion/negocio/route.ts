import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { bloqueoPanelCerrado } from '@/lib/billing/billing-guard';
import { capacidadesDe } from '@/lib/gestion/actor-reglas';
import { cobrosDelNegocio, informesDelNegocio, portadaDelNegocio } from '@/lib/gestion/negocio-servidor';

// Tentare Manager: el negocio en el móvil (cifras de «Hoy», Cobros e Informes). SOLO lectura.
//
// Solo la propietaria: es la única que en el panel ve a la vez el dinero y los informes (`capacidadesDe().negocio`).
// Por POST, como el resto de Manager, para que nada quede en la URL. Sin copia en el navegador: lleva importes y,
// en Cobros, nombres.

export const dynamic = 'force-dynamic';

const LEER = { portada: portadaDelNegocio, cobros: cobrosDelNegocio, informes: informesDelNegocio } as const;
type Que = keyof typeof LEER;
const esQue = (x: unknown): x is Que => typeof x === 'string' && Object.hasOwn(LEER, x);

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as { que?: unknown } | null;
  if (!esQue(body?.que)) return NextResponse.json({ error: 'Petición no válida' }, { status: 400 });
  try {
    const sesion = await verificarSesionStaff(req);
    if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    if (!capacidadesDe(sesion.rol).negocio) return NextResponse.json({ error: 'No tienes permiso para esto' }, { status: 403 });
    const limited = await enforceRateLimit(req, 'gestion-negocio', { max: 40, windowSeconds: 60 }, sesion.userId);
    if (limited) return limited;
    // Con el panel cerrado, tampoco llamando aquí directamente.
    const bloqueo = await bloqueoPanelCerrado(sesion.studioId);
    if (bloqueo) return bloqueo;
    // Con la sede de la que son: Manager no enseña cifras de una con el nombre de otra.
    return NextResponse.json({ studioId: sesion.studioId, ...await LEER[body.que](sesion.studioId) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorInterno('gestion/negocio:POST', err, 'No hemos podido cargarlo. Vuelve a intentarlo.');
  }
}
