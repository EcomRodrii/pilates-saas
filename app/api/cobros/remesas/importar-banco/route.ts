import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { puedeMoverDinero } from '@/lib/permisos-reglas';
import { enforceRateLimit } from '@/lib/rate-limit';
import { importarFicheroBanco } from '@/lib/billing/remesas-servidor';

export const dynamic = 'force-dynamic';

// Importa un fichero XML del banco (pain.002 o camt.054) y concilia: rechazos y devoluciones vuelven a deber el recibo
// (por la misma vía que «El banco lo devolvió»); aceptaciones y procesados solo se registran. Idempotente.
export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'cobros-importar-banco', { max: 10, windowSeconds: 60 });
  if (limited) return limited;
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeMoverDinero(sesion.rol)) return NextResponse.json({ error: 'Tu rol no puede importar ficheros del banco' }, { status: 403 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  const b = await req.json().catch(() => null) as { contenido?: unknown } | null;
  if (typeof b?.contenido !== 'string' || !b.contenido.trim()) return NextResponse.json({ error: 'Falta el fichero' }, { status: 400 });
  const r = await importarFicheroBanco(admin, { studioId: sesion.studioId, actor: { userId: sesion.userId, rol: sesion.rol }, contenido: b.contenido, ahoraISO: new Date().toISOString() });
  if (!r.ok) return NextResponse.json({ error: r.error, codigo: r.codigo }, { status: r.http });
  return NextResponse.json({ ok: true, yaImportado: r.yaImportado, resumen: r.resumen });
}
