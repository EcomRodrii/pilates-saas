import { NextRequest, NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { puedeMoverDinero } from '@/lib/permisos-reglas';
import { enforceRateLimit } from '@/lib/rate-limit';
import { hoyEnEstudio } from '@/lib/utils';
import { planificarCambioConDiferencia } from '@/lib/billing/cambio-cuota';
import { leerCambioDeCuota, SIN_COBRAR_DIFERENCIA } from '@/lib/billing/cambio-cuota-servidor';
import { simularCambio } from '@/lib/membresias/simular-servidor';
import { leerSimular } from '@/lib/membresias/simulacion';
import { registrarAuditoriaServidor } from '@/lib/auditoria/registrar-servidor';
import { reevaluarSinRomper } from '@/lib/lista-espera/reevaluar-sin-romper';

export const dynamic = 'force-dynamic';

// ─────────────────────────────────────────────────────────────────────────────
// «Cambiar plan» a una cuota MÁS CARA cobrando la diferencia proporcional.
//
// Dinero real, así que:
//  · Solo roles que mueven dinero (`puedeMoverDinero`), y el estudio sale SIEMPRE
//    de la sesión: cada lectura y la propia función de base de datos filtran por
//    él, así que el id de una cuota de otro estudio es «no encontrada».
//  · El IMPORTE lo calcula el servidor (`planificarCambioConDiferencia` →
//    `diferenciaCambioPlan`). El que manda el navegador solo comprueba que la
//    persona confirmó la cifra que hoy sale; si no coincide, 409 con la nueva.
//  · El cambio (cuota nueva + recibo PENDIENTE + baja de la antigua) lo hace
//    `cambiar_cuota_con_diferencia` en UNA transacción: o pasa todo o no pasa
//    nada, y repetir la petición (doble clic, red que reintenta) no duplica
//    nada: los ids salen de la cuota que se cambia.
//  · Aquí NO se cobra. El recibo queda PENDIENTE y se cobra por los caminos de
//    siempre (tarjeta guardada con su guardia de modo de Stripe, o «marcar
//    cobrado» por `confirmarCobro`). El recibo no entra solo en el dunning: queda
//    PENDIENTE a la vista en «Pagos» y «Quién me debe» hasta que alguien lo cobre
//    o la alumna pague desde su app. Nunca hay plan nuevo sin su recibo.
//  · La función de base de datos REVALIDA bajo candado lo que esta ruta leyó (fecha
//    de renovación, recibos sin cobrar, cuota de Stripe) antes de escribir.
//  · `simular: true`: solo lee y devuelve la simulación del contrato (§4) con la misma
//    lectura y las mismas reglas (`lib/membresias/simular-servidor.ts`). No escribe nada.
// ─────────────────────────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeMoverDinero(sesion.rol)) {
    return NextResponse.json({ error: 'Tu rol no puede cobrar un cambio de plan' }, { status: 403 });
  }
  const limitado = await enforceRateLimit(req, 'suscripciones-cambiar-con-diferencia', { max: 30, windowSeconds: 60 }, sesion.userId);
  if (limitado) return limitado;

  const cuerpo = await req.json().catch(() => null) as Record<string, unknown> | null;
  const socioId = typeof cuerpo?.socioId === 'string' ? cuerpo.socioId : '';
  const suscripcionActualId = typeof cuerpo?.suscripcionActualId === 'string' ? cuerpo.suscripcionActualId : '';
  const planNuevoId = typeof cuerpo?.planNuevoId === 'string' ? cuerpo.planNuevoId : '';
  const importeConfirmado = typeof cuerpo?.importeConfirmado === 'number' ? cuerpo.importeConfirmado : Number.NaN;
  const simular = leerSimular(cuerpo);
  if (simular === null) return NextResponse.json({ error: 'Petición no válida: «simular» debe ser true o false.' }, { status: 400 });
  if (!socioId || !suscripcionActualId || !planNuevoId || (!simular && !Number.isFinite(importeConfirmado))) {
    return NextResponse.json({ error: 'Petición no válida' }, { status: 400 });
  }

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  const studioId = sesion.studioId;

  if (simular) {
    const r = await simularCambio(admin, studioId, { socioId, suscripcionActualId, planNuevoId, cuando: 'ahora', hoy: hoyEnEstudio() });
    return r.ok ? NextResponse.json(r.simulacion) : NextResponse.json({ error: r.error }, { status: r.status });
  }

  // La opción es del estudio (apagada de serie): la puerta de servidor no depende de la pantalla.
  const { data: ajuste } = await admin.from('studios').select('cobro_proporcional_alta_activo').eq('id', studioId).maybeSingle();
  if (ajuste?.cobro_proporcional_alta_activo !== true) {
    return NextResponse.json({ error: 'El cobro proporcional no está activado en este estudio (Configuración › Cobros).', codigo: 'AJUSTE_APAGADO' }, { status: 409 });
  }

  const leido = await leerCambioDeCuota(admin, studioId, { suscripcionActualId, planNuevoId }, SIN_COBRAR_DIFERENCIA, 'cambiar-con-diferencia');
  if (!leido.ok) {
    return NextResponse.json(
      { error: leido.paso === 'cuota' ? 'No se ha podido leer la cuota. Inténtalo otra vez.' : 'No se ha podido comprobar el plan. Inténtalo otra vez.' },
      { status: 500 },
    );
  }
  const { cuota, planActual, planNuevo, recibosSinCobrar } = leido.lectura;

  const hoy = hoyEnEstudio();
  const decision = planificarCambioConDiferencia({
    cuota, planActual, planNuevo, socioId, recibosSinCobrar, hoyISO: hoy, importeConfirmado,
  });
  // Un reintento de un cambio que YA se hizo: la cuota antigua está CANCELADA y la
  // nueva existe. Se contesta con lo hecho (idempotente), no con un error que
  // haría creer que no pasó.
  if (!decision.ok && decision.codigo === 'CUOTA_NO_ACTIVA') {
    const { data: hecha } = await admin.from('suscripciones').select('id')
      .eq('id', `sus-camb-${suscripcionActualId}`).eq('studio_id', studioId)
      .eq('socio_id', socioId).eq('plan_id', planNuevoId).maybeSingle();
    if (hecha) return NextResponse.json({ ok: true, yaHecho: true, suscripcionId: hecha.id, reciboId: `rec-camb-${suscripcionActualId}` });
  }
  if (!decision.ok) {
    return NextResponse.json(
      { error: decision.error, codigo: decision.codigo, ...(decision.importe !== undefined ? { importe: decision.importe } : {}) },
      { status: decision.status },
    );
  }

  const { data: res, error: errRpc } = await admin.rpc('cambiar_cuota_con_diferencia', {
    p_studio_id: studioId,
    p_socio_id: socioId,
    p_sus_actual_id: suscripcionActualId,
    p_plan_nuevo_id: planNuevoId,
    p_importe: decision.importe,
    p_concepto: decision.concepto,
    p_hoy: hoy,
    p_fecha_fin_esperada: cuota?.fechaFin ?? null,
  });
  if (errRpc) {
    // La tarifa nueva tiene un máximo de altas y está completa: no se ha tocado nada.
    if (errRpc.message.includes('CUPO_ALTAS_LLENO') || errRpc.message.includes('CAPACIDAD_LLENA')) {
      return NextResponse.json({ error: 'Esa cuota está completa de momento. En la tarifa verás por qué; elige otra o libera una plaza.', codigo: 'CUPO_ALTAS_LLENO' }, { status: 409 });
    }
    if (errRpc.message.includes('CUOTA_SIN_EMPEZAR')) {
      return NextResponse.json({ error: 'La cuota que ha comprado aún no ha empezado: hasta su fecha de inicio solo se puede cancelar, no cambiar por otra.', codigo: 'CUOTA_SIN_EMPEZAR' }, { status: 409 });
    }
    // P0001/P0002: la función dice «no» con una regla (la cuota cambió entre
    // medias). Nada se escribió. Cualquier otro error: tampoco (todo o nada).
    const regla = errRpc.code === 'P0001' || errRpc.code === 'P0002';
    if (!regla) Sentry.captureException(new Error(`[cambiar-con-diferencia] ${errRpc.message}`), { tags: { area: 'cobros' }, extra: { studioId, suscripcionActualId } });
    return NextResponse.json(
      { error: regla ? 'La cuota ha cambiado mientras tanto. Recarga la ficha y vuelve a intentarlo.' : 'No se ha podido cambiar el plan: no se ha tocado nada. Inténtalo otra vez.' },
      { status: regla ? 409 : 500 },
    );
  }
  const hecho = (res ?? {}) as { ya_hecho?: boolean; suscripcion_id?: string; recibo_id?: string };

  // El libro de auditoría: esta ruta escribe con service-role y el trigger no ve
  // quién fue. Solo la primera vez (un reintento no repite el apunte).
  if (!hecho.ya_hecho) {
    await registrarAuditoriaServidor(admin, {
      sesion, tabla: 'suscripciones', filaId: suscripcionActualId, operacion: 'UPDATE', socioId,
      antes: { estado: 'ACTIVA', plan_id: cuota?.planId ?? null },
      despues: { estado: 'CANCELADA', plan_id: planNuevoId },
      contexto: {
        accion: 'CUOTA_CAMBIADA_CON_DIFERENCIA', plan_id: planNuevoId, concepto: decision.concepto, importe: decision.importe,
      },
    });
  }
  // El plan nuevo puede cubrir actividades que el anterior no cubría.
  await reevaluarSinRomper(admin, studioId, socioId);
  return NextResponse.json({
    ok: true, yaHecho: Boolean(hecho.ya_hecho),
    suscripcionId: hecho.suscripcion_id, reciboId: hecho.recibo_id, importe: decision.importe,
  });
}
