import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { tieneFeature, COLUMNAS_PLAN, planDeFila } from '@/lib/billing/entitlements';
import { requireSupabaseAdmin } from '@/lib/db/supabase-admin';
import { dbGetAutonomiaConfig, dbSetAutonomiaConfig, dbAsegurarCampanaAutopilot } from '@/lib/decision/db';
import { TIPOS_AUTONOMIA_PERMITIDOS, MAX_DIARIO_TOPE, fusionarConfig, accesoAutopilot, type AutonomiaConfig } from '@/lib/decision/autonomia';

// Config del "piloto automático" del Decision OS. Solo el propietario, y solo con
// plan que incluya el Centro de Control (misma puerta que el resto de /decisiones).
async function guard(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return { error: NextResponse.json({ error: 'No autorizado' }, { status: 401 }) };
  if (accesoAutopilot(sesion.rol, true) === 'rol') return { error: NextResponse.json({ error: 'No autorizado' }, { status: 403 }) };
  const { data: studio } = await requireSupabaseAdmin().from('studios').select(COLUMNAS_PLAN).eq('id', sesion.studioId).single();
  if (accesoAutopilot(sesion.rol, !!studio && tieneFeature(planDeFila(studio), 'decisiones')) !== 'ok') {
    return { error: NextResponse.json({ error: 'Tu plan no incluye el Centro de Control' }, { status: 403 }) };
  }
  return { studioId: sesion.studioId, usuarioId: sesion.userId };
}

export async function GET(req: NextRequest) {
  const g = await guard(req);
  if ('error' in g) return g.error;
  const config = await dbGetAutonomiaConfig(g.studioId);
  return NextResponse.json({ config, tiposDisponibles: TIPOS_AUTONOMIA_PERMITIDOS, maxDiarioTope: MAX_DIARIO_TOPE });
}

export async function PUT(req: NextRequest) {
  const g = await guard(req);
  if ('error' in g) return g.error;
  const body = await req.json().catch(() => null) as Partial<AutonomiaConfig> | null;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error: 'Cuerpo no válido' }, { status: 400 });
  // Sobre la config actual: un cliente que no envíe un campo (una pestaña
  // abierta antes de los límites de Autopilot) no lo devuelve a su valor por
  // defecto. dbSetAutonomiaConfig sanea el resultado (descarta tipos no
  // permitidos, acota topes) y devuelve la config realmente guardada.
  const actual = await dbGetAutonomiaConfig(g.studioId);
  const nueva = fusionarConfig(actual, body);
  const guardada = await dbSetAutonomiaConfig(g.studioId, nueva, g.usuarioId);
  if (!guardada) return NextResponse.json({ error: 'No se ha podido guardar' }, { status: 500 });
  // Lo que consigue Autopilot se mide como una campaña más (Crecimiento F2): al
  // encenderlo se crea su enlace, que llevan los correos del motor. Si la
  // propietaria la borra, deja de medirse y no se recrea hasta que lo vuelva a
  // encender.
  if (guardada.activa && !actual.activa) await dbAsegurarCampanaAutopilot(g.studioId);
  return NextResponse.json({ config: guardada });
}
