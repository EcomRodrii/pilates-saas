import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { puedeGestionarCalendario } from '@/lib/permisos-reglas';
import { rangoAgendaValido } from '@/lib/student/agenda-instructora';
import { agendaDelEstudio, MAX_DIAS_AGENDA_GESTION } from '@/lib/gestion/agenda-servidor';

// Tentare Manager (Fase 2): la agenda del equipo entre dos días (YYYY-MM-DD, ambos incluidos), como mucho una semana.
//
//   POST { desde, hasta }  → { clases }
//
// Solo recuentos, ningún dato de clientas (ver `lib/gestion/agenda-servidor.ts`). La sede sale de
// la sesión. El instructor también lee aquí el calendario general del estudio (24-dic-2026),
// solo lectura; sus clases, con su lista, siguen saliendo de `/api/portal/instructora/agenda`. POST
// y no GET, como el resto de rutas de las apps: ningún dato acaba en la URL ni en los registros del CDN.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as { desde?: unknown; hasta?: unknown } | null;
  if (!rangoAgendaValido(body?.desde, body?.hasta, MAX_DIAS_AGENDA_GESTION)) {
    return NextResponse.json({ error: 'Fechas no válidas' }, { status: 400 });
  }
  try {
    const sesion = await verificarSesionStaff(req);
    if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    if (!puedeGestionarCalendario(sesion.rol) && sesion.rol !== 'INSTRUCTOR') {
      return NextResponse.json({ error: 'No tienes permiso para esto' }, { status: 403 });
    }
    const limited = await enforceRateLimit(req, 'gestion-agenda', { max: 60, windowSeconds: 60 }, sesion.userId);
    if (limited) return limited;

    const agenda = await agendaDelEstudio({
      studioId: sesion.studioId, desde: body!.desde as string, hasta: body!.hasta as string,
    });
    return NextResponse.json(agenda);
  } catch (err) {
    return errorInterno('gestion/agenda:POST', err, 'No hemos podido cargar la agenda. Vuelve a intentarlo.');
  }
}
