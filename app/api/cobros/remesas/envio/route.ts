import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { puedeMoverDinero } from '@/lib/permisos-reglas';
import { registrarEnvioManual } from '@/lib/billing/remesas-servidor';

export const dynamic = 'force-dynamic';

// «La he subido a la web de mi banco»: REGISTRO MANUAL del estudio. Queda como declarado por el estudio, nunca como
// confirmación del banco (esa solo llega importando un fichero del banco).
export async function POST(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeMoverDinero(sesion.rol)) return NextResponse.json({ error: 'Tu rol no puede gestionar remesas' }, { status: 403 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  const b = await req.json().catch(() => null) as { remesaId?: unknown; fechaEnvio?: unknown; nota?: unknown } | null;
  if (typeof b?.remesaId !== 'string' || typeof b.fechaEnvio !== 'string') return NextResponse.json({ error: 'Datos no válidos' }, { status: 400 });
  const r = await registrarEnvioManual(admin, { studioId: sesion.studioId, actor: { userId: sesion.userId, rol: sesion.rol }, remesaId: b.remesaId, fechaEnvio: b.fechaEnvio, nota: typeof b.nota === 'string' ? b.nota : undefined });
  if (!r.ok) return NextResponse.json({ error: r.error, codigo: r.codigo }, { status: r.http });
  return NextResponse.json({ ok: true });
}
