import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { requireSupabaseAdmin } from '@/lib/db/supabase-admin';
import { puedeGestionarClientas, puedeMoverDinero } from '@/lib/permisos-reglas';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { simularBaja } from '@/lib/membresias/simular-servidor';
import { hoyEnEstudio } from '@/lib/utils';

export const dynamic = 'force-dynamic';

// Baja de una cuota con PREAVISO (migr 20261218130000). Tres acciones sobre la misma cuenta, que hace la base:
//   · previsualizar: dice si entra en plazo, la fecha efectiva y el último cobro previsto. No escribe nada.
//   · confirmar: fija la baja con el mismo cálculo. Idempotente: repetirla no mueve la fecha.
//   · revocar: quita la baja (vuelve a renovar).
//   · simular: la simulación del contrato (§4) de una baja `ahora` o `al_vencer`, con o sin preaviso. Solo lee
//     (`lib/membresias/simular-servidor.ts`); con preaviso es la misma `baja_preaviso_evaluar`.
// Al confirmar, `fechaEfectivaEsperada` (la simulada): si la cuenta de hoy da otra, 409 `SIMULACION_CAMBIADA` sin escribir.
// ⚠️ Cliente service-role: la RLS no filtra. Todo va acotado a `studio_id` de la sesión.
export async function POST(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeGestionarClientas(sesion.rol)) return NextResponse.json({ error: 'Sin permiso' }, { status: 403 });
  const limite = await enforceRateLimit(req, 'baja-preaviso', { max: 60, windowSeconds: 60 }, sesion.userId);
  if (limite) return limite;
  let body: { suscripcionId?: unknown; accion?: unknown; cuando?: unknown; fechaEfectivaEsperada?: unknown } = {};
  try { body = await req.json(); } catch { /* cuerpo vacío */ }
  const suscripcionId = typeof body.suscripcionId === 'string' ? body.suscripcionId : '';
  const accion = body.accion;
  if (!suscripcionId || (accion !== 'previsualizar' && accion !== 'confirmar' && accion !== 'revocar' && accion !== 'simular')) {
    return NextResponse.json({ error: 'Datos no válidos' }, { status: 400 });
  }
  if (accion === 'simular' && body.cuando !== 'ahora' && body.cuando !== 'al_vencer') {
    return NextResponse.json({ error: 'Datos no válidos' }, { status: 400 });
  }
  // Fijar o quitar una baja cambia cobros futuros: mismo permiso que la RLS de `suscripciones` (propietaria y recepción).
  // Previsualizar solo lee y queda para quien gestiona clientas. Simular enseña cobros de una baja que solo puede dar
  // quien mueve dinero: mismo permiso que ejecutarla.
  if (accion !== 'previsualizar' && !puedeMoverDinero(sesion.rol)) return NextResponse.json({ error: 'Sin permiso' }, { status: 403 });
  const admin = requireSupabaseAdmin();
  try {
    if (accion === 'simular') {
      const r = await simularBaja(admin, sesion.studioId, { suscripcionId, cuando: body.cuando as 'ahora' | 'al_vencer', hoy: hoyEnEstudio() });
      return r.ok ? NextResponse.json(r.simulacion) : NextResponse.json({ error: r.error }, { status: r.status });
    }
    // Confirmar lo simulado: se vuelve a hacer la MISMA cuenta y, si la fecha efectiva ya no es la que se vio, no se fija nada.
    if (accion === 'confirmar' && typeof body.fechaEfectivaEsperada === 'string') {
      const { data, error } = await admin.rpc('baja_preaviso_evaluar', { p_studio_id: sesion.studioId, p_suscripcion_id: suscripcionId });
      if (error) throw error;
      const f = (data as Record<string, unknown>[] | null)?.[0];
      if (f?.aplica === true && f.fecha_efectiva !== body.fechaEfectivaEsperada) {
        return NextResponse.json({
          error: 'La fecha de la baja ha cambiado desde que la viste. Revísala y vuelve a confirmar.',
          codigo: 'SIMULACION_CAMBIADA', fechaEfectiva: f.fecha_efectiva,
        }, { status: 409 });
      }
    }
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
