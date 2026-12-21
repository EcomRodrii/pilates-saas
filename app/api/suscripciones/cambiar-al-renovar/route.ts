import { NextRequest, NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { puedeMoverDinero } from '@/lib/permisos-reglas';
import { enforceRateLimit } from '@/lib/rate-limit';
import { hoyEnEstudio } from '@/lib/utils';
import { planificarCambioAlRenovar } from '@/lib/billing/cambio-cuota';
import { registrarAuditoriaServidor } from '@/lib/auditoria/registrar-servidor';

export const dynamic = 'force-dynamic';

// ─────────────────────────────────────────────────────────────────────────────
// «Cambiar plan» de una cuota a otra MANTENIENDO la fecha de renovación: el
// periodo ya pagado no se cobra otra vez y el precio nuevo llega con la renovación
// de siempre. Sirve para subir y para bajar; es la alternativa a cobrar la
// diferencia (`cambiar-con-diferencia`) o a empezar un ciclo nuevo hoy.
//
//  · Solo roles que mueven dinero, y el estudio sale SIEMPRE de la sesión: el id de
//    una cuota de otro estudio es «no encontrada».
//  · Aquí no se cobra ni se devuelve nada. Lo hace `cambiar_cuota_al_renovar` en UNA
//    transacción (cuota nueva + baja de la antigua), idempotente por el id de la
//    antigua, y revalida bajo candado lo que esta ruta leyó.
// ─────────────────────────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeMoverDinero(sesion.rol)) {
    return NextResponse.json({ error: 'Tu rol no puede cambiar el plan de un cliente' }, { status: 403 });
  }
  const limitado = await enforceRateLimit(req, 'suscripciones-cambiar-al-renovar', { max: 30, windowSeconds: 60 }, sesion.userId);
  if (limitado) return limitado;

  const cuerpo = await req.json().catch(() => null) as Record<string, unknown> | null;
  const socioId = typeof cuerpo?.socioId === 'string' ? cuerpo.socioId : '';
  const suscripcionActualId = typeof cuerpo?.suscripcionActualId === 'string' ? cuerpo.suscripcionActualId : '';
  const planNuevoId = typeof cuerpo?.planNuevoId === 'string' ? cuerpo.planNuevoId : '';
  if (!socioId || !suscripcionActualId || !planNuevoId) {
    return NextResponse.json({ error: 'Petición no válida' }, { status: 400 });
  }

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  const studioId = sesion.studioId;

  const { data: cuota, error: errCuota } = await admin.from('suscripciones')
    .select('id, socio_id, estado, fecha_fin, plan_id, stripe_subscription_id, baja_al_vencer, baja_efectiva_en, es_cortesia')
    .eq('id', suscripcionActualId).eq('studio_id', studioId).maybeSingle();
  if (errCuota) {
    Sentry.captureException(new Error(`[cambiar-al-renovar] cuota: ${errCuota.message}`), { tags: { area: 'cobros' } });
    return NextResponse.json({ error: 'No se ha podido leer la cuota. Inténtalo otra vez.' }, { status: 500 });
  }

  const idsPlanes = [planNuevoId, ...(cuota?.plan_id ? [cuota.plan_id as string] : [])];
  const [{ data: planes, error: errPlanes }, { data: sinCobrar, error: errRecibos }] = await Promise.all([
    admin.from('planes_tarifa').select('id, nombre, tipo, precio, activo, periodicidad_meses, reparto_sesiones')
      .eq('studio_id', studioId).in('id', idsPlanes),
    admin.from('recibos').select('id')
      .eq('studio_id', studioId).eq('suscripcion_id', suscripcionActualId)
      .in('estado', ['PENDIENTE', 'EN_CURSO', 'FALLIDO', 'DEVUELTO']).limit(1),
  ]);
  if (errPlanes || errRecibos) {
    Sentry.captureException(new Error(`[cambiar-al-renovar] lectura: ${(errPlanes ?? errRecibos)?.message}`), { tags: { area: 'cobros' } });
    return NextResponse.json({ error: 'No se ha podido comprobar el plan. Inténtalo otra vez.' }, { status: 500 });
  }
  const plan = (id: string | null | undefined) => {
    const p = (planes ?? []).find(x => x.id === id);
    return p ? {
      id: p.id as string, nombre: p.nombre as string, tipo: p.tipo as string, precio: Number(p.precio),
      activo: Boolean(p.activo), periodicidadMeses: (p.periodicidad_meses as number | null) ?? null,
      conReparto: p.reparto_sesiones != null,
    } : null;
  };

  const hoy = hoyEnEstudio();
  const nuevaId = `sus-renov-${suscripcionActualId}`;
  const decision = planificarCambioAlRenovar({
    cuota: cuota ? {
      id: cuota.id as string, socioId: (cuota.socio_id as string | null) ?? null, estado: cuota.estado as string,
      fechaFin: (cuota.fecha_fin as string | null) ?? null, planId: (cuota.plan_id as string | null) ?? null,
      stripeSubscriptionId: (cuota.stripe_subscription_id as string | null) ?? null,
      esCortesia: (cuota.es_cortesia as boolean | null) ?? null,
      bajaAlVencer: (cuota.baja_al_vencer as boolean | null) ?? null, bajaEfectivaEn: (cuota.baja_efectiva_en as string | null) ?? null,
    } : null,
    planActual: plan(cuota?.plan_id as string | null),
    planNuevo: plan(planNuevoId),
    socioId,
    recibosSinCobrar: (sinCobrar ?? []).length > 0,
    hoyISO: hoy,
  });
  // Reintento de un cambio que YA se hizo: se contesta con lo hecho, no con un error.
  if (!decision.ok && decision.codigo === 'CUOTA_NO_ACTIVA') {
    const { data: hecha } = await admin.from('suscripciones').select('id')
      .eq('id', nuevaId).eq('studio_id', studioId).eq('socio_id', socioId).eq('plan_id', planNuevoId).maybeSingle();
    if (hecha) return NextResponse.json({ ok: true, yaHecho: true, suscripcionId: hecha.id });
  }
  if (!decision.ok) {
    return NextResponse.json({ error: decision.error, codigo: decision.codigo }, { status: decision.status });
  }

  const { data: res, error: errRpc } = await admin.rpc('cambiar_cuota_al_renovar', {
    p_studio_id: studioId,
    p_socio_id: socioId,
    p_sus_actual_id: suscripcionActualId,
    p_plan_nuevo_id: planNuevoId,
    p_hoy: hoy,
    p_fecha_fin_esperada: (cuota?.fecha_fin as string | null) ?? null,
  });
  if (errRpc) {
    if (errRpc.message.includes('CUPO_ALTAS_LLENO')) {
      return NextResponse.json({ error: 'Esa cuota está completa de momento. Elige otra o libera una plaza.', codigo: 'CUPO_ALTAS_LLENO' }, { status: 409 });
    }
    // El aforo del estudio no admite a una más con esa cuota (no es que la cuota haya cambiado).
    if (errRpc.message.includes('CAPACIDAD_LLENA')) {
      return NextResponse.json({ error: 'No queda sitio en el estudio para esa cuota. Elige otra o libera una plaza.', codigo: 'CAPACIDAD_LLENA' }, { status: 409 });
    }
    // P0001/P0002: una regla dice que no (la cuota cambió entre medias). Nada se escribió.
    const regla = errRpc.code === 'P0001' || errRpc.code === 'P0002';
    if (!regla) Sentry.captureException(new Error(`[cambiar-al-renovar] ${errRpc.message}`), { tags: { area: 'cobros' }, extra: { studioId, suscripcionActualId } });
    return NextResponse.json(
      { error: regla ? 'La cuota ha cambiado mientras tanto. Recarga la ficha y vuelve a intentarlo.' : 'No se ha podido cambiar el plan: no se ha tocado nada. Inténtalo otra vez.' },
      { status: regla ? 409 : 500 },
    );
  }
  const hecho = (res ?? {}) as { ya_hecho?: boolean; suscripcion_id?: string };

  // El libro de auditoría: esta ruta escribe con service-role y el trigger no ve quién
  // fue. Solo la primera vez (un reintento no repite el apunte).
  if (!hecho.ya_hecho) {
    await registrarAuditoriaServidor(admin, {
      sesion, tabla: 'suscripciones', filaId: suscripcionActualId, operacion: 'UPDATE', socioId,
      antes: { estado: 'ACTIVA', plan_id: (cuota?.plan_id as string | null) ?? null },
      despues: { estado: 'CANCELADA', plan_id: planNuevoId },
      contexto: { accion: 'CUOTA_CAMBIADA_AL_RENOVAR', plan_id: planNuevoId, fecha_renovacion: decision.fechaRenovacion },
    });
  }
  return NextResponse.json({
    ok: true, yaHecho: Boolean(hecho.ya_hecho), suscripcionId: hecho.suscripcion_id ?? nuevaId, fechaRenovacion: decision.fechaRenovacion,
  });
}
