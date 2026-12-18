import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { puedeMoverDinero } from '@/lib/permisos-reglas';
import { enforceRateLimit } from '@/lib/rate-limit';
import { registrarRemesaGenerada } from '@/lib/billing/remesas-servidor';
import { registrarAccesoBancarioSinBloquear } from '@/lib/billing/acceso-bancario';

export const dynamic = 'force-dynamic';

async function guardia(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return { error: NextResponse.json({ error: 'No autorizado' }, { status: 401 }) };
  if (!puedeMoverDinero(sesion.rol)) return { error: NextResponse.json({ error: 'Tu rol no puede gestionar remesas' }, { status: 403 }) };
  const admin = getSupabaseAdmin();
  if (!admin) return { error: NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 }) };
  return { sesion, admin };
}

// Remesas del estudio con su estado y la traza de eventos (quién lo afirma: sistema, registro manual del estudio o fichero del banco).
export async function GET(req: NextRequest) {
  const g = await guardia(req);
  if ('error' in g) return g.error;
  const { data: remesas, error } = await g.admin.from('remesas_sepa').select('id, mensaje_id, estado, n_recibos, total_centimos, fecha_cargo, creada_en').eq('studio_id', g.sesion.studioId).order('creada_en', { ascending: false }).limit(30);
  if (error) return NextResponse.json({ error: 'No se han podido leer las remesas.' }, { status: 500 });
  const ids = (remesas ?? []).map(r => r.id as string);
  const { data: eventos } = ids.length === 0 ? { data: [] } : await g.admin.from('remesas_sepa_eventos').select('remesa_id, estado, origen, detalle, creado_en').eq('studio_id', g.sesion.studioId).in('remesa_id', ids).order('creado_en');
  return NextResponse.json({ remesas: remesas ?? [], eventos: eventos ?? [] }, { headers: { 'Cache-Control': 'no-store' } });
}

// Se llama tras preparar el fichero: deja constancia de la remesa (GENERADA → DESCARGADA). No afirma que llegara al banco.
export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'cobros-remesas', { max: 20, windowSeconds: 60 });
  if (limited) return limited;
  const g = await guardia(req);
  if ('error' in g) return g.error;
  const b = await req.json().catch(() => null) as { reciboIds?: unknown; mensajeId?: unknown; xmlSha256?: unknown; fechaCargo?: unknown } | null;
  if (!b || !Array.isArray(b.reciboIds) || !b.reciboIds.every(x => typeof x === 'string') || typeof b.mensajeId !== 'string') return NextResponse.json({ error: 'Datos no válidos' }, { status: 400 });
  const r = await registrarRemesaGenerada(g.admin, {
    studioId: g.sesion.studioId, actor: { userId: g.sesion.userId, rol: g.sesion.rol }, reciboIds: b.reciboIds as string[], mensajeId: b.mensajeId,
    xmlSha256: typeof b.xmlSha256 === 'string' ? b.xmlSha256 : null, fechaCargo: typeof b.fechaCargo === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.fechaCargo) ? b.fechaCargo : null,
  });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.http });
  // El fichero con los IBAN lo monta y descarga el navegador de quien genera la remesa: aquí queda la constancia (sin datos bancarios).
  await registrarAccesoBancarioSinBloquear(g.admin, {
    studioId: g.sesion.studioId, userId: g.sesion.userId, rol: g.sesion.rol, operacion: 'DESCARGA', objeto: 'MANDATO_SEPA',
    objetoId: r.remesaId, cantidad: (b.reciboIds as string[]).length, finalidad: 'descargar el fichero de la remesa SEPA', origen: 'api/cobros/remesas',
  });
  return NextResponse.json({ ok: true, remesaId: r.remesaId });
}
