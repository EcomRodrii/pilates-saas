import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { puedeGestionarEquipo } from '@/lib/permisos-reglas';
import { errorDeAcceso } from '@/lib/usuarios/errores';
import { gastarInvitacion } from '@/lib/sustituciones/enlaces';

export const dynamic = 'force-dynamic';

// Quitar o devolver el acceso al panel/app. La persona sigue en el equipo (da de baja en Equipo
// si ya no trabaja aquí). Las reglas se repiten dentro de la función SQL, en una transacción.
export async function POST(req: NextRequest) {
  const limitado = await enforceRateLimit(req, 'usuarios-acceso', { max: 20, windowSeconds: 60 });
  if (limitado) return limitado;
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeGestionarEquipo(sesion.rol)) return NextResponse.json({ error: 'No tienes permiso para cambiar accesos' }, { status: 403 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  const body = (await req.json().catch(() => null)) as { instructorId?: unknown; accion?: unknown } | null;
  const instructorId = typeof body?.instructorId === 'string' ? body.instructorId : null;
  const accion = body?.accion === 'quitar' || body?.accion === 'devolver' ? body.accion : null;
  if (!instructorId || !accion) return NextResponse.json({ error: 'Faltan datos' }, { status: 400 });

  const { error } = await admin.rpc('usuarios_cambiar_acceso', {
    p_studio_id: sesion.studioId,
    p_instructor_id: instructorId,
    p_actor_uid: sesion.userId,
    p_actor_rol: sesion.rol,
    p_quitar: accion === 'quitar',
  });
  if (error) {
    const r = errorDeAcceso(error.message);
    if (r.http >= 500) console.error('[usuarios/acceso]', error);
    return NextResponse.json({ error: r.error }, { status: r.http });
  }
  // Una invitación pendiente muere con el acceso: devolverlo no la resucita, se envía otra.
  if (accion === 'quitar') {
    try {
      await gastarInvitacion(admin, sesion.studioId, instructorId);
    } catch (e) {
      console.error('[usuarios/acceso] no se pudo anular la invitación pendiente', e);
    }
  }
  return NextResponse.json({ ok: true });
}
