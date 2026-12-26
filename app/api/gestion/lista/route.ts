import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { puedeGestionarCalendario, puedeVerFinanzas } from '@/lib/permisos-reglas';
import { listaDeClase, marcarAsistencia, porAprobarDelEstudio, type ActorLista } from '@/lib/portal-instructora/lista-servidor';
import { ACCIONES_LISTA, type AccionLista } from '@/lib/gestion/actor-reglas';

// Tentare Manager (Fase 2): la lista de una clase para el equipo (propietaria, gerencia, recepción).
//
//   POST { sesionId, accion: 'leer' }                              → la lista
//   POST { accion: 'por-aprobar' }                                 → las reservas de la sede que esperan un sí o un no
//   POST { sesionId, reservaId, accion: 'asistio' | 'deshacer' | 'no-vino' | 'quitar-no-vino' }
//
// La instructora no entra por aquí: Manager le sirve su lista por su puerta de siempre
// (`/api/portal/instructora/lista`), que la limita a sus clases y a «Asistió». Aquí la sede sale de
// la sesión, nunca del body, y una clase de otra sede responde igual que una que no existe (404).
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as
    { sesionId?: unknown; reservaId?: unknown; accion?: unknown } | null;
  const accion = body?.accion;
  const porAprobar = accion === 'por-aprobar';
  const sesionId = typeof body?.sesionId === 'string' ? body.sesionId : null;
  if (!sesionId && !porAprobar) return NextResponse.json({ error: 'Falta la clase' }, { status: 400 });
  const leer = accion === 'leer' || porAprobar;
  if (!leer && !ACCIONES_LISTA.includes(accion as AccionLista)) {
    return NextResponse.json({ error: 'Acción no válida' }, { status: 400 });
  }
  const reservaId = typeof body?.reservaId === 'string' ? body.reservaId : null;
  if (!leer && !reservaId) return NextResponse.json({ error: 'Falta el cliente' }, { status: 400 });

  try {
    const sesion = await verificarSesionStaff(req);
    if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    if (!puedeGestionarCalendario(sesion.rol) || sesion.rol === 'INSTRUCTOR') {
      return NextResponse.json({ error: 'No tienes permiso para esto' }, { status: 403 });
    }
    // Holgado: una clase llena son 12-15 toques seguidos, y recepción lleva varias.
    const limited = await enforceRateLimit(req, 'gestion-lista', { max: 120, windowSeconds: 60 }, sesion.userId);
    if (limited) return limited;

    const actor: ActorLista = {
      tipo: 'equipo', studioId: sesion.studioId, rol: sesion.rol, userId: sesion.userId, verDinero: puedeVerFinanzas(sesion.rol),
    };
    if (porAprobar) return NextResponse.json({ porAprobar: await porAprobarDelEstudio(sesion.studioId) });
    if (!sesionId) return NextResponse.json({ error: 'Falta la clase' }, { status: 400 });
    if (leer) {
      const lista = await listaDeClase({ ...actor, sesionId });
      if (!lista) return NextResponse.json({ error: 'No encontramos esta clase.' }, { status: 404 });
      return NextResponse.json(lista);
    }
    const r = await marcarAsistencia({ ...actor, sesionId, reservaId: reservaId as string, accion: accion as AccionLista });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json({ ok: true, estado: r.estado, cambio: r.cambio, ...(r.aviso ? { aviso: r.aviso } : {}) });
  } catch (err) {
    return errorInterno('gestion/lista:POST', err, 'No hemos podido guardar la lista. Vuelve a intentarlo.');
  }
}
