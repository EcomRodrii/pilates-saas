// Ensayo de extremo a extremo de #3198 contra una base real: el CÓDIGO DEL SERVIDOR de
// verdad (`asignarPlan` y `reactivarSuscripcionServidor` con sus deps de Supabase, la
// entrega real de la Caja) sobre la migración 20261220203152. Lo que se comprueba es lo
// que queda escrito en la base, no lo que devuelve la función:
//  · alta con prorrateo: importe calculado por el servidor, una fila y un recibo; un
//    importe manipulado no escribe nada; el reintento no duplica;
//  · reactivar lo vendido y cobrado en la Caja: sin cobrar otra vez;
//  · reactivar con un recibo pendiente: ese recibo, ninguno más; el reintento no duplica;
//  · cuota de Stripe: convive con un bono; otra cuota mensual no la toca ni escribe nada;
//  · Caja y panel a la vez: una sola matrícula y nunca dos cuotas;
//  · cupo de la tarifa al límite: rechazo sin escrituras parciales (ni baja de la cuota
//    anterior, ni recibos, ni auditoría).
// Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';
import { asignarPlan } from '../../lib/billing/cortesia-servidor.ts';
import { reactivarSuscripcionServidor } from '../../lib/billing/reactivar-servidor.ts';
import { depsCortesiaSupabase, depsReactivarSupabase } from '../../lib/billing/cortesia-deps.ts';
import { cicloYCobroDeAlta } from '../../lib/billing/prorrateo.ts';
import { entregarVentaPOS } from '../../lib/pos/venta-servidor.ts';
import { leerPresupuesto } from '../../lib/pos/total-esperado.ts';
import { hoyEnEstudio } from '../../lib/utils.ts';

const admin = clienteAdminLocal();
let n = 0;
const sufijo = () => `${process.pid}${Date.now()}${++n}`;
const susId = () => `sus-ens${sufijo()}`;
const recId = (p = 'rec-') => `${p}ens${sufijo()}`;

async function conEstudio(prueba: (studio: StudioFixture) => Promise<void>) {
  const studio = await crearStudioConPropietaria(admin);
  try {
    await prueba(studio);
  } finally {
    const ventas = ((await admin.from('ventas_pos').select('id').eq('studio_id', studio.studioId)).data ?? []).map(v => v.id as string);
    if (ventas.length) await admin.from('ventas_pos_lineas').delete().in('venta_id', ventas);
    await admin.from('ventas_pos').delete().eq('studio_id', studio.studioId);
    await admin.from('tarifa_altas_plazas').delete().eq('studio_id', studio.studioId);
    await admin.from('recibos').delete().eq('studio_id', studio.studioId);
    await admin.from('suscripciones').delete().eq('studio_id', studio.studioId);
    await admin.from('planes_tarifa').delete().eq('studio_id', studio.studioId);
    await admin.from('socios').delete().eq('studio_id', studio.studioId);
    await limpiarFixtures(admin, [studio]);
  }
}

const sesion = (studio: StudioFixture) => ({ userId: studio.authUserId, studioId: studio.studioId, rol: 'PROPIETARIO' });

async function nuevoPlan(studioId: string, o: Record<string, unknown>) {
  const id = `plan-ens${sufijo()}`;
  const { error } = await admin.from('planes_tarifa').insert({ id, studio_id: studioId, activo: true, ...o });
  assert.ok(!error, error?.message);
  return id;
}
const cuotaPlan = (studioId: string, extra: Record<string, unknown> = {}) =>
  nuevoPlan(studioId, { nombre: 'Mensual', precio: 60, tipo: 'MENSUAL', periodicidad_meses: 1, ...extra });
const bonoPlan = (studioId: string, extra: Record<string, unknown> = {}) =>
  nuevoPlan(studioId, { nombre: 'Bono 10', precio: 90, tipo: 'BONO', sesiones: 10, validez_dias: 90, ...extra });

async function filas(studioId: string, socio: string) {
  const [s, r, a] = await Promise.all([
    admin.from('suscripciones').select('id, plan_id, estado, fecha_fin, sesiones_restantes').eq('studio_id', studioId).eq('socio_id', socio),
    admin.from('recibos').select('id, concepto, importe, estado, suscripcion_id').eq('studio_id', studioId).eq('socio_id', socio),
    admin.from('auditoria_estudio').select('id').eq('studio_id', studioId).eq('socio_id', socio),
  ]);
  return { subs: s.data ?? [], recibos: r.data ?? [], auditoria: a.data ?? [] };
}

/** El cuerpo que manda la pantalla para un alta, con el ciclo que calcula la pantalla. */
function cuerpoAlta(plan: { id: string; tipo: 'MENSUAL' | 'BONO'; precio: number; sesiones?: number; validezDias?: number },
  socio: string, o: { proporcional?: boolean; cancelar?: string[]; importe?: number } = {}) {
  const ahora = new Date().toISOString();
  const hoy = hoyEnEstudio(new Date(ahora));
  const c = cicloYCobroDeAlta(
    { tipo: plan.tipo, precio: plan.precio, sesiones: plan.sesiones ?? null, validezDias: plan.validezDias ?? null, periodicidadMeses: plan.tipo === 'MENSUAL' ? 1 : undefined },
    ahora, hoy, o.proporcional === true, 3, null,
  );
  const id = susId();
  const importe = o.importe ?? c.importe;
  return {
    id, hoy, ciclo: c,
    cuerpo: {
      socioId: socio, planId: plan.id, modo: 'NORMAL',
      suscripcion: { id, fechaInicio: hoy, fechaFin: c.fechaFin, sesionesRestantes: c.sesionesRestantes },
      reciboCuota: importe > 0 ? { id: recId(c.prefijoRecibo), concepto: plan.tipo === 'MENSUAL' ? 'Mensual' : 'Bono 10', importe, fechaVencimiento: hoy } : null,
      matriculaReciboId: recId(), cancelar: o.cancelar ?? [],
    },
  };
}

async function ventaCaja(studio: StudioFixture, socio: string, planId: string, estado: 'PAGADA' | 'PENDIENTE_PAGO') {
  const base = {
    p_studio_id: studio.studioId, p_socio_id: socio, p_lineas: [{ tipo: 'PLAN', referenciaId: planId, cantidad: 1 }],
    p_descuento_tipo: null, p_descuento_valor: null, p_codigo_descuento_id: null, p_metodo_pago: 'TARJETA', p_caja_id: null,
    p_vendido_por: studio.authUserId, p_vendido_por_nombre: 'Prueba', p_efectivo_recibido: null, p_idempotencia_clave: null,
    p_estado_inicial: estado, p_notas: null,
  };
  const pres = await admin.rpc('registrar_venta_pos', { ...base, p_venta_id: `vpos-ens${sufijo()}`, p_solo_calcular: true });
  const p = leerPresupuesto(pres.error?.message ?? '');
  if (!p) return { error: pres.error, ventaId: null as string | null };
  const ventaId = `vpos-ens${sufijo()}`;
  const r = await admin.rpc('registrar_venta_pos', { ...base, p_venta_id: ventaId, p_total_esperado: p.total, p_solo_calcular: false });
  return { error: r.error, ventaId: r.error ? null : ventaId };
}

test('ensayo · alta con prorrateo: importe del servidor, una fila y un recibo; manipulado no escribe; el reintento no duplica', async () => {
  await conEstudio(async studio => {
    assert.ok(!(await admin.from('studios').update({ cobro_proporcional_alta_activo: true, cobro_proporcional_dias_minimos: 3 }).eq('id', studio.studioId)).error);
    const socio = await crearSocia(admin, studio.studioId);
    const plan = await cuotaPlan(studio.studioId);
    const deps = depsCortesiaSupabase(admin);

    const malo = cuerpoAlta({ id: plan, tipo: 'MENSUAL', precio: 60 }, socio, { proporcional: true, importe: 1 });
    const r0 = await asignarPlan(deps, sesion(studio), malo.cuerpo);
    assert.equal(r0.status, 409, JSON.stringify(r0.body));
    assert.deepEqual(await filas(studio.studioId, socio), { subs: [], recibos: [], auditoria: [] }, 'un importe manipulado no escribe nada');

    const a = cuerpoAlta({ id: plan, tipo: 'MENSUAL', precio: 60 }, socio, { proporcional: true });
    const r1 = await asignarPlan(deps, sesion(studio), a.cuerpo);
    assert.equal(r1.status, 200, JSON.stringify(r1.body));
    const r2 = await asignarPlan(deps, sesion(studio), a.cuerpo);
    assert.equal(r2.status, 200, JSON.stringify(r2.body));
    assert.equal(r2.body.yaHecho, true);
    const f = await filas(studio.studioId, socio);
    assert.equal(f.subs.length, 1);
    assert.equal(f.subs[0].fecha_fin, a.ciclo.fechaFin);
    const cuota = f.recibos.filter(x => x.suscripcion_id === a.id);
    assert.equal(cuota.length, a.ciclo.importe > 0 ? 1 : 0, 'un recibo de la cuota (o ninguno si el tramo es 0)');
    if (cuota.length) assert.equal(Number(cuota[0].importe), a.ciclo.importe);
    assert.equal(f.auditoria.length, 1, 'una sola auditoría del alta');
    console.log(`[evidencia] alta con prorrateo hoy=${a.hoy}: fin=${a.ciclo.fechaFin} importe=${a.ciclo.importe} recibo=${cuota[0]?.id ?? '—'}; reintento yaHecho, filas=1`);
  });
});

test('ensayo · reactivar un bono vendido y cobrado en la Caja: sin cobrar otra vez, con sus sesiones', async () => {
  await conEstudio(async studio => {
    const socio = await crearSocia(admin, studio.studioId);
    const bono = await bonoPlan(studio.studioId);
    const v = await ventaCaja(studio, socio, bono, 'PAGADA');
    assert.ok(v.ventaId, v.error?.message);
    const e = await entregarVentaPOS(admin, { studioId: studio.studioId, ventaId: v.ventaId! });
    assert.equal(e.suscripcionesCreadas, 1, JSON.stringify(e));
    const antes = await filas(studio.studioId, socio);
    const sus = antes.subs[0].id as string;
    assert.ok(!(await admin.from('suscripciones').update({ estado: 'CANCELADA', sesiones_restantes: 7 }).eq('id', sus)).error);

    const deps = depsReactivarSupabase(admin);
    const c = await reactivarSuscripcionServidor(deps, sesion(studio), { suscripcionId: sus });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.deepEqual([c.body.caso, c.body.importe], ['PERIODO_PAGADO', 0]);
    const r = await reactivarSuscripcionServidor(deps, sesion(studio), { suscripcionId: sus, confirmar: true, importeEsperado: 0, casoEsperado: 'PERIODO_PAGADO' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const tras = await filas(studio.studioId, socio);
    assert.deepEqual([tras.subs[0].estado, tras.subs[0].sesiones_restantes], ['ACTIVA', 7]);
    assert.equal(tras.recibos.length, antes.recibos.length, 'ningún recibo nuevo');
    const otra = await reactivarSuscripcionServidor(deps, sesion(studio), { suscripcionId: sus, confirmar: true, importeEsperado: 0, casoEsperado: 'PERIODO_PAGADO' });
    assert.equal(otra.status, 409, 'reintento: ya está activa');
    assert.equal((await filas(studio.studioId, socio)).recibos.length, antes.recibos.length);
    console.log(`[evidencia] reactivar venta de Caja cobrada: caso=PERIODO_PAGADO importe=0, recibos ${antes.recibos.length}→${tras.recibos.length}, reintento 409`);
  });
});

test('ensayo · reactivar con un recibo pendiente: ese recibo y ninguno más; el reintento no duplica', async () => {
  await conEstudio(async studio => {
    const socio = await crearSocia(admin, studio.studioId);
    const plan = await bonoPlan(studio.studioId, { matricula: 0 });
    const a = cuerpoAlta({ id: plan, tipo: 'BONO', precio: 90, sesiones: 10, validezDias: 90 }, socio);
    assert.equal((await asignarPlan(depsCortesiaSupabase(admin), sesion(studio), a.cuerpo)).status, 200);
    assert.ok(!(await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', a.id)).error);
    const antes = await filas(studio.studioId, socio);
    const pendiente = antes.recibos.find(x => x.suscripcion_id === a.id && x.estado === 'PENDIENTE');
    assert.ok(pendiente);

    const deps = depsReactivarSupabase(admin);
    const c = await reactivarSuscripcionServidor(deps, sesion(studio), { suscripcionId: a.id });
    assert.deepEqual([c.body.caso, c.body.importe, c.body.reciboId], ['RECIBO_PENDIENTE', 90, pendiente!.id]);
    const r = await reactivarSuscripcionServidor(deps, sesion(studio), { suscripcionId: a.id, confirmar: true, importeEsperado: 90, casoEsperado: 'RECIBO_PENDIENTE' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const r2 = await reactivarSuscripcionServidor(deps, sesion(studio), { suscripcionId: a.id, confirmar: true, importeEsperado: 90, casoEsperado: 'RECIBO_PENDIENTE' });
    assert.equal(r2.status, 409);
    const tras = await filas(studio.studioId, socio);
    assert.deepEqual(tras.recibos.map(x => x.id).sort(), antes.recibos.map(x => x.id).sort(), 'ni un recibo más');
    assert.equal(tras.subs.find(x => x.id === a.id)?.estado, 'ACTIVA');
    console.log(`[evidencia] reactivar con recibo pendiente: reutiliza ${pendiente!.id}, recibos ${antes.recibos.length}→${tras.recibos.length}, reintento 409`);
  });
});

test('ensayo · cuota de Stripe: un bono convive sin tocarla; otra cuota mensual no la cancela ni escribe nada; no se reactiva con recibo local', async () => {
  await conEstudio(async studio => {
    const socio = await crearSocia(admin, studio.studioId);
    const cuota = await cuotaPlan(studio.studioId, { matricula: 0 });
    const bono = await bonoPlan(studio.studioId, { matricula: 0 });
    const stripe = susId();
    assert.ok(!(await admin.from('suscripciones').insert({ id: stripe, studio_id: studio.studioId, socio_id: socio, plan_id: cuota, estado: 'ACTIVA',
      fecha_inicio: hoyEnEstudio(), fecha_fin: hoyEnEstudio(new Date(Date.now() + 20 * 86_400_000)), stripe_subscription_id: 'sub_ficticia_ensayo' })).error);
    const deps = depsCortesiaSupabase(admin);

    const conBono = await asignarPlan(deps, sesion(studio), cuerpoAlta({ id: bono, tipo: 'BONO', precio: 90, sesiones: 10, validezDias: 90 }, socio).cuerpo);
    assert.equal(conBono.status, 200, JSON.stringify(conBono.body));
    const tras = await filas(studio.studioId, socio);
    assert.equal(tras.subs.find(x => x.id === stripe)?.estado, 'ACTIVA');

    const otra = await asignarPlan(deps, sesion(studio), cuerpoAlta({ id: cuota, tipo: 'MENSUAL', precio: 60 }, socio, { cancelar: [stripe] }).cuerpo);
    assert.equal(otra.status, 409);
    assert.equal(otra.body.codigo, 'CUOTA_STRIPE');
    const despues = await filas(studio.studioId, socio);
    assert.equal(despues.subs.length, tras.subs.length);
    assert.equal(despues.recibos.length, tras.recibos.length);
    assert.equal(despues.subs.find(x => x.id === stripe)?.estado, 'ACTIVA');

    assert.ok(!(await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', stripe)).error);
    const re = await reactivarSuscripcionServidor(depsReactivarSupabase(admin), sesion(studio), { suscripcionId: stripe, confirmar: true, importeEsperado: 60, casoEsperado: 'NUEVO_CICLO' });
    assert.equal(re.body.codigo, 'CUOTA_STRIPE');
    assert.equal((await filas(studio.studioId, socio)).recibos.filter(x => x.suscripcion_id === stripe).length, 0);
    console.log('[evidencia] Stripe: bono 200 con la cuota intacta; otra cuota 409 CUOTA_STRIPE sin escrituras; reactivar 409 sin recibo local');
  });
});

test('ensayo · Caja y panel a la vez: una sola matrícula, y nunca dos cuotas', async () => {
  await conEstudio(async studio => {
    const bono = await bonoPlan(studio.studioId, { matricula: 15 });
    const cuota = await cuotaPlan(studio.studioId, { matricula: 0 });
    const deps = depsCortesiaSupabase(admin);
    const resumen: string[] = [];
    for (let i = 0; i < 4; i++) {
      // Matrícula: venta de Caja y alta del panel del primer plan a la vez.
      const socio = await crearSocia(admin, studio.studioId);
      const [caja, panel] = await Promise.all([
        ventaCaja(studio, socio, bono, 'PENDIENTE_PAGO'),
        asignarPlan(deps, sesion(studio), cuerpoAlta({ id: bono, tipo: 'BONO', precio: 90, sesiones: 10, validezDias: 90 }, socio).cuerpo),
      ]);
      const lineasMat = caja.ventaId
        ? ((await admin.from('ventas_pos_lineas').select('nombre').eq('venta_id', caja.ventaId)).data ?? []).filter(l => String(l.nombre).startsWith('Matrícula')).length
        : 0;
      const recibosMat = (await filas(studio.studioId, socio)).recibos.filter(x => String(x.concepto).startsWith('Matrícula')).length;
      assert.equal(lineasMat + recibosMat, 1, `vuelta ${i}: matrícula ${lineasMat}+${recibosMat} (caja ${caja.error?.message ?? 'ok'}, panel ${panel.status})`);
      resumen.push(`m${i}:caja=${lineasMat}/panel=${recibosMat}`);

      // Cuota: venta de Caja y alta del panel de una cuota a la vez → como mucho una.
      const otra = await crearSocia(admin, studio.studioId);
      const [caja2, panel2] = await Promise.all([
        ventaCaja(studio, otra, cuota, 'PENDIENTE_PAGO'),
        asignarPlan(deps, sesion(studio), cuerpoAlta({ id: cuota, tipo: 'MENSUAL', precio: 60 }, otra).cuerpo),
      ]);
      const ganan = [Boolean(caja2.ventaId), panel2.status === 200].filter(Boolean).length;
      assert.equal(ganan, 1, `vuelta ${i}: cuotas ${ganan} (caja ${caja2.error?.message ?? 'ok'}, panel ${panel2.status} ${JSON.stringify(panel2.body)})`);
      resumen.push(`c${i}:${caja2.ventaId ? 'caja' : 'panel'}`);
    }
    console.log(`[evidencia] Caja y panel concurrentes: ${resumen.join(' ')}`);
  });
});

test('ensayo · cupo de la tarifa al límite: rechazo sin escrituras parciales (la cuota anterior sigue, sin recibos ni auditoría)', async () => {
  await conEstudio(async studio => {
    const llena = await cuotaPlan(studio.studioId, { nombre: 'Con cupo', max_altas_activas: 1, matricula: 0 });
    const vieja = await cuotaPlan(studio.studioId, { nombre: 'Anterior', matricula: 0 });
    const deps = depsCortesiaSupabase(admin);
    const ocupa = await crearSocia(admin, studio.studioId);
    assert.equal((await asignarPlan(deps, sesion(studio), cuerpoAlta({ id: llena, tipo: 'MENSUAL', precio: 60 }, ocupa).cuerpo)).status, 200);

    const socio = await crearSocia(admin, studio.studioId);
    const anterior = cuerpoAlta({ id: vieja, tipo: 'MENSUAL', precio: 60 }, socio);
    assert.equal((await asignarPlan(deps, sesion(studio), anterior.cuerpo)).status, 200);
    const antes = await filas(studio.studioId, socio);

    const r = await asignarPlan(deps, sesion(studio), cuerpoAlta({ id: llena, tipo: 'MENSUAL', precio: 60 }, socio, { cancelar: [anterior.id] }).cuerpo);
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.body.codigo, 'CUPO_ALTAS_LLENO');
    assert.deepEqual(await filas(studio.studioId, socio), antes, 'nada cambia: ni baja de la anterior, ni recibos, ni auditoría');

    // Reactivar con el cupo lleno: tampoco escribe nada.
    const cancelada = susId();
    assert.ok(!(await admin.from('suscripciones').insert({ id: cancelada, studio_id: studio.studioId, socio_id: await crearSocia(admin, studio.studioId), plan_id: llena,
      estado: 'CANCELADA', fecha_inicio: hoyEnEstudio(), fecha_fin: hoyEnEstudio(new Date(Date.now() - 5 * 86_400_000)) })).error);
    const re = await reactivarSuscripcionServidor(depsReactivarSupabase(admin), sesion(studio), { suscripcionId: cancelada, confirmar: true, importeEsperado: 60, casoEsperado: 'NUEVO_CICLO' });
    assert.equal(re.body.codigo, 'CUPO_ALTAS_LLENO', JSON.stringify(re.body));
    const { data: sigue } = await admin.from('suscripciones').select('estado').eq('id', cancelada).single();
    assert.equal(sigue?.estado, 'CANCELADA');
    assert.equal(((await admin.from('recibos').select('id').eq('suscripcion_id', cancelada)).data ?? []).length, 0);
    console.log('[evidencia] cupo lleno: alta 409 CUPO_ALTAS_LLENO sin cambios; reactivar 409 sin recibo y sigue CANCELADA');
  });
});

/** Lo que define la renovación y el próximo cobro de una cuota. */
async function huellaCuota(susId: string) {
  const s = (await admin.from('suscripciones').select('estado, fecha_inicio, fecha_fin, baja_al_vencer, plan_id, stripe_subscription_id').eq('id', susId).single()).data;
  const r = ((await admin.from('recibos').select('id, estado, importe, fecha_vencimiento').eq('suscripcion_id', susId).order('id')).data ?? []);
  return { s, r };
}

test('ensayo · un bono convive con la cuota manual y con la de Stripe (ficha y Caja): la cuota, su renovación y su próximo cobro no cambian', async () => {
  await conEstudio(async studio => {
    const cuota = await cuotaPlan(studio.studioId, { matricula: 0 });
    const bono = await bonoPlan(studio.studioId, { matricula: 0 });
    const deps = depsCortesiaSupabase(admin);
    const { suscripcionesQueDaDeBajaElAlta } = await import('../../lib/billing/alta-bajas.ts');
    const planes = [{ id: cuota, tipo: 'MENSUAL' }, { id: bono, tipo: 'BONO' }];
    /** Lo que manda la ficha: las bajas las decide la regla única. */
    const cancelarDeLaFicha = async (socio: string, tipo: string) => {
      const filas = ((await admin.from('suscripciones').select('id, socio_id, plan_id, estado, sesiones_restantes, stripe_subscription_id').eq('studio_id', studio.studioId).eq('socio_id', socio)).data ?? [])
        .map(x => ({ id: x.id as string, socioId: x.socio_id as string, planId: x.plan_id as string, estado: x.estado as string, sesionesRestantes: x.sesiones_restantes as number | null, stripeSubscriptionId: x.stripe_subscription_id as string | null }));
      return suscripcionesQueDaDeBajaElAlta({ socioId: socio, tipoPlanNuevo: tipo, suscripciones: filas, planes }).map(x => x.id);
    };

    // Cuota manual con su recibo del mes.
    const manual = await crearSocia(admin, studio.studioId);
    const alta = cuerpoAlta({ id: cuota, tipo: 'MENSUAL', precio: 60 }, manual);
    assert.equal((await asignarPlan(deps, sesion(studio), alta.cuerpo)).status, 200);
    // Cuota de Stripe (ficticia: nada llega a Stripe).
    const conStripe = await crearSocia(admin, studio.studioId);
    const stripe = susId();
    assert.ok(!(await admin.from('suscripciones').insert({ id: stripe, studio_id: studio.studioId, socio_id: conStripe, plan_id: cuota, estado: 'ACTIVA',
      fecha_inicio: hoyEnEstudio(), fecha_fin: hoyEnEstudio(new Date(Date.now() + 20 * 86_400_000)), stripe_subscription_id: 'sub_ficticia_convive' })).error);

    for (const [socio, cuotaId] of [[manual, alta.id], [conStripe, stripe]] as const) {
      const antes = await huellaCuota(cuotaId);
      // Ficha: un bono no la da de baja.
      const cancelar = await cancelarDeLaFicha(socio, 'BONO');
      assert.deepEqual(cancelar, [], 'la ficha no manda dar de baja la cuota');
      const b = await asignarPlan(deps, sesion(studio), cuerpoAlta({ id: bono, tipo: 'BONO', precio: 90, sesiones: 10, validezDias: 90 }, socio, { cancelar }).cuerpo);
      assert.equal(b.status, 200, JSON.stringify(b.body));
      // Una pantalla desfasada que pida darla de baja con un bono tampoco puede.
      const forzada = await asignarPlan(deps, sesion(studio), cuerpoAlta({ id: bono, tipo: 'BONO', precio: 90, sesiones: 10, validezDias: 90 }, socio, { cancelar: [cuotaId] }).cuerpo);
      assert.equal(forzada.status, 409);
      // Caja: vender y entregar un bono, tampoco.
      const v = await ventaCaja(studio, socio, bono, 'PAGADA');
      assert.ok(v.ventaId, v.error?.message);
      assert.equal((await entregarVentaPOS(admin, { studioId: studio.studioId, ventaId: v.ventaId! })).suscripcionesCreadas, 1);
      assert.deepEqual(await huellaCuota(cuotaId), antes, 'misma cuota: estado, fechas, renovación y recibos');
      const bonos = ((await admin.from('suscripciones').select('id').eq('socio_id', socio).eq('plan_id', bono).eq('estado', 'ACTIVA')).data ?? []).length;
      assert.equal(bonos, 2, 'los dos bonos (ficha y Caja) conviven con la cuota');
    }

    // Sustituir es explícito: otra cuota mensual da de baja la manual (una sola cuota activa)...
    const cambio = await cancelarDeLaFicha(manual, 'MENSUAL');
    assert.deepEqual(cambio, [alta.id]);
    const cuota2 = await cuotaPlan(studio.studioId, { nombre: 'Mensual 2', matricula: 0 });
    planes.push({ id: cuota2, tipo: 'MENSUAL' });
    const r = await asignarPlan(deps, sesion(studio), cuerpoAlta({ id: cuota2, tipo: 'MENSUAL', precio: 60 }, manual, { cancelar: cambio }).cuerpo);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await huellaCuota(alta.id)).s?.estado, 'CANCELADA');
    const mensuales = ((await admin.from('suscripciones').select('id, plan_id').eq('socio_id', manual).eq('estado', 'ACTIVA')).data ?? []).filter(x => x.plan_id !== bono);
    assert.equal(mensuales.length, 1, 'una sola cuota mensual activa');
    // ...y la de Stripe no se toca desde aquí: antes, en Stripe.
    const s2 = await asignarPlan(deps, sesion(studio), cuerpoAlta({ id: cuota2, tipo: 'MENSUAL', precio: 60 }, conStripe, { cancelar: await cancelarDeLaFicha(conStripe, 'MENSUAL') }).cuerpo);
    assert.equal(s2.body.codigo, 'CUOTA_STRIPE');
    assert.equal((await huellaCuota(stripe)).s?.estado, 'ACTIVA');
    console.log('[evidencia] bono convive: cuota manual y Stripe intactas tras bono de ficha y de Caja; cambio de cuota explícito deja 1 mensual; Stripe 409 CUOTA_STRIPE');
  });
});
