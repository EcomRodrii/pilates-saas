import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { reactivarSuscripcionServidor } from '@/lib/billing/reactivar-servidor';
import { depsReactivarSupabase } from '@/lib/billing/cortesia-deps';

export const dynamic = 'force-dynamic';

// Reactivar una suscripción cancelada desde el panel: `confirmar: false` devuelve lo que
// se cobraría (lo ve recepción antes de confirmar) y `confirmar: true` lo hace, con el
// importe que vio. Qué se cobra lo decide la base (`reactivar_suscripcion`). El estudio
// sale SIEMPRE de la sesión, nunca del cuerpo.
export async function POST(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const limitado = await enforceRateLimit(req, 'suscripciones-reactivar', { max: 60, windowSeconds: 60 }, sesion.userId);
  if (limitado) return limitado;
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  const cuerpo = await req.json().catch(() => null);
  const r = await reactivarSuscripcionServidor(depsReactivarSupabase(admin), sesion, cuerpo);
  return NextResponse.json(r.body, { status: r.status });
}
