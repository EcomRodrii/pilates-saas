import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { requireSupabaseAdmin } from '@/lib/db/supabase-admin';
import { puedeGestionarClientas } from '@/lib/permisos-reglas';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { reservasRespectoDeLaPausa } from '@/lib/pausas/servidor';
import { esReservaPlazaFija } from '@/lib/reservas/plaza-fija-id';
import { masDias } from '@/lib/utils';

export const dynamic = 'force-dynamic';

// Vista previa de una baja al final del periodo (I-025): qué tiene reservado DESPUÉS del último día. Solo lee.
// Qué se cancela lo siguen decidiendo las reglas de siempre; aquí no se escribe ni se cambia ninguna.
// ⚠️ Cliente service-role: todo va acotado a `studio_id` de la sesión.
export async function POST(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeGestionarClientas(sesion.rol)) return NextResponse.json({ error: 'Sin permiso' }, { status: 403 });
  const limite = await enforceRateLimit(req, 'baja-reservas', { max: 60, windowSeconds: 60 }, sesion.userId);
  if (limite) return limite;
  let body: { suscripcionId?: unknown; hasta?: unknown } = {};
  try { body = await req.json(); } catch { /* cuerpo vacío */ }
  const suscripcionId = typeof body.suscripcionId === 'string' ? body.suscripcionId : '';
  const hasta = typeof body.hasta === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.hasta) ? body.hasta : '';
  if (!suscripcionId || !hasta) return NextResponse.json({ error: 'Datos no válidos' }, { status: 400 });
  const admin = requireSupabaseAdmin();
  try {
    const { data: sus, error } = await admin.from('suscripciones').select('socio_id')
      .eq('id', suscripcionId).eq('studio_id', sesion.studioId).maybeSingle();
    if (error) throw error;
    if (!sus) return NextResponse.json({ error: 'Cuota no encontrada' }, { status: 404 });
    const { dentro } = await reservasRespectoDeLaPausa(admin, {
      studioId: sesion.studioId, socioId: sus.socio_id as string, desde: masDias(hasta, 1), vuelveEl: null,
    });
    const reservas = dentro
      .sort((a, b) => a.inicio.localeCompare(b.inicio))
      .map(r => ({ inicio: r.inicio, claseFija: esReservaPlazaFija(r.id) }));
    return NextResponse.json({ reservas });
  } catch (e) {
    return errorInterno('baja-reservas', e);
  }
}
