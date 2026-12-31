import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { puedeGestionarSede } from '@/lib/permisos-reglas';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { registrarAuditoriaServidor } from '@/lib/auditoria/registrar-servidor';
import { cancelarSesionPorMinimoNoAlcanzado } from '@/lib/db/supabase-data-admin';
import { consultarReapertura, reabrirClase } from '@/lib/cierres/reabrir-clase-servidor';

export const dynamic = 'force-dynamic';
// Si el cierre vuelve mientras se reabre, se cancela otra vez con sus avisos.
export const maxDuration = 60;

// Reabrir una clase cancelada por un festivo o cierre ya retirado (lib/cierres/reabrir-clase.ts).
//   GET  ?sesionId=   → { estado } (por qué se puede o no; no escribe)
//   POST { sesionId } → { ok }
// Mismo permiso que declarar y quitar cierres. La sede sale de la sesión, nunca del body.
async function contexto(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return { error: NextResponse.json({ error: 'No autorizado' }, { status: 401 }) };
  if (!puedeGestionarSede(sesion.rol)) return { error: NextResponse.json({ error: 'No autorizado' }, { status: 403 }) };
  const admin = getSupabaseAdmin();
  if (!admin) return { error: NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 }) };
  return { sesion, admin };
}

export async function GET(req: NextRequest) {
  const ctx = await contexto(req);
  if ('error' in ctx) return ctx.error;
  const sesionId = req.nextUrl.searchParams.get('sesionId');
  if (!sesionId) return NextResponse.json({ error: 'Falta la clase' }, { status: 400 });
  const r = await consultarReapertura(ctx.admin, ctx.sesion.studioId, sesionId);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ estado: r.estado });
}

export async function POST(req: NextRequest) {
  const ctx = await contexto(req);
  if ('error' in ctx) return ctx.error;
  const body = await req.json().catch(() => null) as { sesionId?: unknown } | null;
  const sesionId = typeof body?.sesionId === 'string' ? body.sesionId : '';
  if (!sesionId) return NextResponse.json({ error: 'Falta la clase' }, { status: 400 });
  const limited = await enforceRateLimit(req, 'clase-reabrir', { max: 20, windowSeconds: 60 }, ctx.sesion.userId);
  if (limited) return limited;
  const r = await reabrirClase(ctx.admin, ctx.sesion.studioId, sesionId, cancelarSesionPorMinimoNoAlcanzado);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  await registrarAuditoriaServidor(ctx.admin, {
    sesion: ctx.sesion, tabla: 'sesiones', filaId: sesionId, operacion: 'UPDATE',
    antes: { cancelada: true }, despues: { cancelada: false }, contexto: { accion: 'CLASE_REABIERTA_TRAS_CIERRE' },
  });
  return NextResponse.json({ ok: true });
}
