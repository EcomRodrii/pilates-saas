import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { asignarPlan } from '@/lib/billing/cortesia-servidor';
import { depsCortesiaSupabase } from '@/lib/billing/cortesia-deps';

export const dynamic = 'force-dynamic';

// Asignar un plan desde el panel (alta normal, cortesía o matrícula eximida), TODO O
// NADA: suscripción, recibo de la cuota, matrícula, baja del plan anterior y
// auditoría en una transacción. Quién puede, el motivo y las validaciones de dinero
// los decide `lib/billing/cortesia-servidor.ts`, probado por rol. El estudio sale
// SIEMPRE de la sesión, nunca del cuerpo.
export async function POST(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const limitado = await enforceRateLimit(req, 'suscripciones-asignar', { max: 60, windowSeconds: 60 }, sesion.userId);
  if (limitado) return limitado;
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  const cuerpo = await req.json().catch(() => null);
  const r = await asignarPlan(depsCortesiaSupabase(admin), sesion, cuerpo);
  return NextResponse.json(r.body, { status: r.status });
}
