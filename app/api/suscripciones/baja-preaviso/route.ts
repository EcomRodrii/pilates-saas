import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { requireSupabaseAdmin } from '@/lib/db/supabase-admin';
import { puedeGestionarClientas, puedeMoverDinero } from '@/lib/permisos-reglas';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';

export const dynamic = 'force-dynamic';

// Baja de una cuota con PREAVISO (migr 20261218130000). Tres acciones sobre la misma cuenta, que hace la base:
//   · previsualizar: dice si entra en plazo, la fecha efectiva y el último cobro previsto. No escribe nada.
//   · confirmar: fija la baja con el mismo cálculo. Idempotente: repetirla no mueve la fecha.
//   · revocar: quita la baja (vuelve a renovar).
// ⚠️ Cliente service-role: la RLS no filtra. Todo va acotado a `studio_id` de la sesión.
export async function POST(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeGestionarClientas(sesion.rol)) return NextResponse.json({ error: 'Sin permiso' }, { status: 403 });
  const limite = await enforceRateLimit(req, 'baja-preaviso', { max: 60, windowSeconds: 60 }, sesion.userId);
  if (limite) return limite;
  let body: { suscripcionId?: unknown; accion?: unknown } = {};
  try { body = await req.json(); } catch { /* cuerpo vacío */ }
  const suscripcionId = typeof body.suscripcionId === 'string' ? body.suscripcionId : '';
  const accion = body.accion;
  if (!suscripcionId || (accion !== 'previsualizar' && accion !== 'confirmar' && accion !== 'revocar')) {
    return NextResponse.json({ error: 'Datos no válidos' }, { status: 400 });
  }
  // Fijar o quitar una baja cambia cobros futuros: mismo permiso que la RLS de `suscripciones` (propietaria y recepción).
  // Previsualizar solo lee y queda para quien gestiona clientas.
  if (accion !== 'previsualizar' && !puedeMoverDinero(sesion.rol)) return NextResponse.json({ error: 'Sin permiso' }, { status: 403 });
  const admin = requireSupabaseAdmin();
  try {
    if (accion === 'revocar') {
      const { data, error } = await admin.rpc('baja_preaviso_revocar', { p_studio_id: sesion.studioId, p_suscripcion_id: suscripcionId });
      if (error) throw error;
      return NextResponse.json({ ok: true, revocada: data === true });
    }
    const rpc = accion === 'confirmar' ? 'baja_preaviso_programar' : 'baja_preaviso_evaluar';
    const { data, error } = await admin.rpc(rpc, { p_studio_id: sesion.studioId, p_suscripcion_id: suscripcionId });
    if (error) {
      if (error.message?.includes('PREAVISO_NO_APLICA')) return NextResponse.json({ aplica: false });
      if (error.message?.includes('SUSCRIPCION_NO_ENCONTRADA')) return NextResponse.json({ error: 'Cuota no encontrada' }, { status: 404 });
      throw error;
    }
    const f = (data as Record<string, unknown>[] | null)?.[0];
    if (!f || f.aplica !== true) return NextResponse.json({ aplica: false });
    return NextResponse.json({
      aplica: true, preavisoDias: f.preaviso_dias, enPlazo: f.en_plazo, siguienteCobro: f.siguiente_cobro, fechaLimite: f.fecha_limite,
      fechaEfectiva: f.fecha_efectiva, ultimoCobro: f.ultimo_cobro, cobroPendiente: f.cobro_pendiente, yaProgramada: f.ya_programada,
      confirmada: accion === 'confirmar',
    });
  } catch (e) {
    return errorInterno('baja-preaviso', e);
  }
}
