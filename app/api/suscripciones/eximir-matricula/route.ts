import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { altaConMatriculaEximida } from '@/lib/billing/cortesia-servidor';
import { depsCortesiaSupabase } from '@/lib/billing/cortesia-deps';

export const dynamic = 'force-dynamic';

// Dar de alta el primer plan de pago con la matrícula eximida expresamente: el alta y
// el apunte de la exención se guardan en una sola transacción (o nada).
// Quién puede (dirección siempre; recepción solo con `studios.recepcion_da_cortesias`),
// el motivo y la auditoría los decide `lib/billing/cortesia-servidor.ts`, probado por
// rol. El estudio sale SIEMPRE de la sesión, nunca del cuerpo.
export async function POST(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const limitado = await enforceRateLimit(req, 'suscripciones-eximir-matricula', { max: 30, windowSeconds: 60 }, sesion.userId);
  if (limitado) return limitado;
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  const cuerpo = await req.json().catch(() => null);
  const r = await altaConMatriculaEximida(depsCortesiaSupabase(admin), sesion, cuerpo);
  return NextResponse.json(r.body, { status: r.status });
}
