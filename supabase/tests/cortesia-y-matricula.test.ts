// Cortesías y matrícula (migr 20261220140000), contra una base de datos real:
//  · `suscripciones.es_cortesia` solo lo marca el servidor: el navegador (propietaria) no puede ni al crear ni al cambiar;
//  · el TPV (`registrar_venta_pos`) no trata una cortesía como «primer plan»: el primer bono de pago lleva matrícula;
//  · con un plan de pago previo, no (nada cambia para quien ya pagó);
//  · `studios.recepcion_da_cortesias` nace en false y la propietaria puede cambiarlo.
// Datos ficticios. Ver `supabase/tests/rls-invariantes.test.ts` para por qué vive aquí.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearInstructora, crearSocia, crearStudioConPropietaria, limpiarFixtures, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';
import { leerPresupuesto } from '../../lib/pos/total-esperado.ts';

const admin = clienteAdminLocal();
let n = 0;
const idUnico = (p: string) => `${p}-cort-${process.pid}-${Date.now()}-${++n}`;
const hoy = () => new Date().toISOString().slice(0, 10);

async function conEstudio(prueba: (studio: StudioFixture) => Promise<void>) {
  const studio = await crearStudioConPropietaria(admin);
  try {
    await prueba(studio);
  } finally {
    await admin.from('recibos').delete().eq('studio_id', studio.studioId);
    await admin.from('suscripciones').delete().eq('studio_id', studio.studioId);
    await admin.from('planes_tarifa').delete().eq('studio_id', studio.studioId);
    await admin.from('socios').delete().eq('studio_id', studio.studioId);
    await admin.from('instructores').delete().eq('studio_id', studio.studioId);
    await limpiarFixtures(admin, [studio]);
  }
}

async function plan(studioId: string, matricula = 15) {
  const id = idUnico('plan');
  const { error } = await admin.from('planes_tarifa').insert({
    id, studio_id: studioId, nombre: 'Bono 10', precio: 80, tipo: 'BONO', sesiones: 10, activo: true, matricula,
  });
  assert.ok(!error, error?.message);
  return id;
}

async function suscripcion(studioId: string, socioId: string, planId: string, esCortesia: boolean) {
  const { error } = await admin.from('suscripciones').insert({
    id: idUnico('sus'), studio_id: studioId, socio_id: socioId, plan_id: planId, estado: 'ACTIVA',
    fecha_inicio: hoy(), sesiones_restantes: 10, es_cortesia: esCortesia,
  });
  assert.ok(!error, error?.message);
}

function presupuesto(studio: StudioFixture, socioId: string, planId: string) {
  return admin.rpc('registrar_venta_pos', {
    p_venta_id: idUnico('vpos'), p_studio_id: studio.studioId, p_socio_id: socioId,
    p_lineas: [{ tipo: 'PLAN', referenciaId: planId, cantidad: 1 }],
    p_descuento_tipo: null, p_descuento_valor: null, p_codigo_descuento_id: null,
    p_metodo_pago: 'TARJETA', p_caja_id: null, p_vendido_por: studio.authUserId, p_vendido_por_nombre: 'Prueba',
    p_efectivo_recibido: null, p_idempotencia_clave: null, p_estado_inicial: 'PAGADA', p_notas: null,
    p_solo_calcular: true,
  });
}

test('es_cortesia: el navegador no puede marcarla ni al crear ni al cambiar; el servidor sí', async () => {
  await conEstudio(async studio => {
    const socio = await crearSocia(admin, studio.studioId);
    const p = await plan(studio.studioId);
    const id = idUnico('sus');
    const ins = await studio.comoPropietaria.from('suscripciones').insert({
      id, studio_id: studio.studioId, socio_id: socio, plan_id: p, estado: 'ACTIVA', fecha_inicio: hoy(), es_cortesia: true,
    });
    assert.ok(ins.error, 'la propietaria no debe poder crear una cortesía saltándose la ruta');
    assert.match(ins.error.message, /CORTESIA_SOLO_SERVIDOR|row-level security/);

    // Ni siquiera una normal: el alta va por el servidor (sin política de INSERT).
    const normal = await studio.comoPropietaria.from('suscripciones').insert({
      id, studio_id: studio.studioId, socio_id: socio, plan_id: p, estado: 'ACTIVA', fecha_inicio: hoy(),
    });
    assert.ok(normal.error, 'el personal no debe poder crear suscripciones con su JWT');
    assert.match(normal.error.message, /row-level security/);

    // La crea el servidor; el navegador no puede convertirla en cortesía (ni al revés).
    const ok = await admin.from('suscripciones').insert({
      id, studio_id: studio.studioId, socio_id: socio, plan_id: p, estado: 'ACTIVA', fecha_inicio: hoy(), fecha_fin: hoy(),
    });
    assert.ok(!ok.error, ok.error?.message);
    // Una de pago sí puede moverle la fecha (el «Cambiar fecha» de la ficha sigue funcionando).
    const enPlazo = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
    const fecha = await studio.comoPropietaria.from('suscripciones').update({ fecha_fin: enPlazo }).eq('id', id);
    assert.ok(!fecha.error, fecha.error?.message);
    const upd = await studio.comoPropietaria.from('suscripciones').update({ es_cortesia: true }).eq('id', id);
    assert.ok(upd.error, 'cambiar la marca desde el navegador debe fallar');
    const { data } = await admin.from('suscripciones').select('es_cortesia').eq('id', id).single();
    assert.equal(data?.es_cortesia, false);

    // El servidor (service_role) sí.
    const srv = await admin.from('suscripciones').update({ es_cortesia: true }).eq('id', id);
    assert.ok(!srv.error, srv.error?.message);

    // Y una cortesía no se alarga ni se cambia de plan desde el navegador.
    const alargar = await studio.comoPropietaria.from('suscripciones').update({ fecha_fin: new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10) }).eq('id', id);
    assert.match(alargar.error?.message ?? '', /CORTESIA_NO_SE_RENUEVA/);
    const otro = await plan(studio.studioId);
    const cambiar = await studio.comoPropietaria.from('suscripciones').update({ plan_id: otro }).eq('id', id);
    assert.match(cambiar.error?.message ?? '', /CORTESIA_NO_SE_RENUEVA|SUSCRIPCION_SOLO_SERVIDOR/);
    const { data: tras } = await admin.from('suscripciones').select('fecha_fin, plan_id').eq('id', id).single();
    assert.deepEqual(tras, { fecha_fin: enPlazo, plan_id: p });
  });
});

test('TPV: tras una cortesía, el primer bono de pago lleva matrícula', async () => {
  await conEstudio(async studio => {
    const socio = await crearSocia(admin, studio.studioId);
    const p = await plan(studio.studioId);
    await suscripcion(studio.studioId, socio, p, true);
    const { error } = await presupuesto(studio, socio, p);
    assert.ok(error);
    assert.deepEqual(leerPresupuesto(error.message), { total: 95, matricula: 15, matriculaPlanId: p }, error.message);
  });
});

test('TPV: con un plan de pago previo no hay matrícula (nada cambia para quien ya pagó)', async () => {
  await conEstudio(async studio => {
    const socio = await crearSocia(admin, studio.studioId);
    const p = await plan(studio.studioId);
    await suscripcion(studio.studioId, socio, p, false);
    const { error } = await presupuesto(studio, socio, p);
    assert.ok(error);
    assert.deepEqual(leerPresupuesto(error.message), { total: 80, matricula: 0, matriculaPlanId: null }, error.message);
  });
});

test('recepcion_da_cortesias: nace en false y la propietaria lo cambia', async () => {
  await conEstudio(async studio => {
    const { data } = await admin.from('studios').select('recepcion_da_cortesias').eq('id', studio.studioId).single();
    assert.equal(data?.recepcion_da_cortesias, false);
    const upd = await studio.comoPropietaria.from('studios').update({ recepcion_da_cortesias: true }).eq('id', studio.studioId);
    assert.ok(!upd.error, upd.error?.message);
    const { data: d2 } = await admin.from('studios').select('recepcion_da_cortesias').eq('id', studio.studioId).single();
    assert.equal(d2?.recepcion_da_cortesias, true);
  });
});

test('recepcion_da_cortesias: ni recepción ni gerencia pueden concedérselo', async () => {
  await conEstudio(async studio => {
    for (const rol of ['RECEPCION', 'MANAGER'] as const) {
      const equipo = await crearInstructora(admin, studio.studioId, rol);
      await equipo.comoInstructora.from('studios').update({ recepcion_da_cortesias: true }).eq('id', studio.studioId);
      const { data } = await admin.from('studios').select('recepcion_da_cortesias').eq('id', studio.studioId).single();
      assert.equal(data?.recepcion_da_cortesias, false, `${rol} no debe poder cambiar el ajuste`);
    }
  });
});

test('una cortesía no pasa a ser de pago desde el navegador: ni «Deshacer» su baja ni reactivarla', async () => {
  await conEstudio(async studio => {
    const socio = await crearSocia(admin, studio.studioId);
    const p = await plan(studio.studioId);
    const id = idUnico('sus');
    const { error } = await admin.from('suscripciones').insert({
      id, studio_id: studio.studioId, socio_id: socio, plan_id: p, estado: 'ACTIVA', fecha_inicio: hoy(),
      es_cortesia: true, baja_al_vencer: true,
    });
    assert.ok(!error, error?.message);
    const deshacer = await studio.comoPropietaria.from('suscripciones').update({ baja_al_vencer: false }).eq('id', id);
    assert.match(deshacer.error?.message ?? '', /CORTESIA_NO_SE_RENUEVA/);
    assert.ok(!(await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', id)).error);
    const reactivar = await studio.comoPropietaria.from('suscripciones').update({ estado: 'ACTIVA' }).eq('id', id);
    assert.match(reactivar.error?.message ?? '', /CORTESIA_NO_SE_RENUEVA/);
  });
});

// Migr 20261220180000: asignar un plan es TODO O NADA (alta, recibos, matrícula, bajas y auditoría).
test('asignar_plan_completo: guarda todo junto, cobra la matrícula una vez y, si algo falla, no deja nada', async () => {
  await conEstudio(async studio => {
    const plan = idUnico('plan');
    const { error: ep } = await admin.from('planes_tarifa').insert({ id: plan, studio_id: studio.studioId, nombre: 'Bono 5', precio: 60, tipo: 'BONO', activo: true, sesiones: 5, matricula: 15 });
    assert.ok(!ep, ep?.message);
    const socio = await crearSocia(admin, studio.studioId);
    const fila = (id: string) => ({ id, studio_id: studio.studioId, socio_id: socio, plan_id: plan, estado: 'ACTIVA', fecha_inicio: hoy(), fecha_fin: null, sesiones_restantes: 5, es_cortesia: false, baja_al_vencer: false });
    const recibo = (id: string, sus: string) => ({ id, studio_id: studio.studioId, socio_id: socio, suscripcion_id: sus, concepto: 'Bono 5', importe: 60, estado: 'PENDIENTE', fecha_vencimiento: hoy(), fecha_cobro: null, fecha_devolucion: null, intentos_reintento: 0 });
    const auditoria = (filaId: string, accion = 'PLAN_ASIGNADO') => ({
      studio_id: studio.studioId, actor_uid: studio.authUserId, actor_rol: 'PROPIETARIO', origen: 'servidor', tabla: 'suscripciones', fila_id: filaId,
      operacion: 'INSERT', socio_id: socio, cambios: null, contexto: { accion }, antes: null, despues: null, motivo: null,
    });
    const asignar = (sus: string, extra: Record<string, unknown> = {}) => admin.rpc('asignar_plan_completo', {
      p_studio_id: studio.studioId, p_socio_id: socio, p_suscripcion: fila(sus), p_recibo_cuota: recibo(`rec-c-${sus}`, sus),
      p_matricula: 'COBRAR_SI_TOCA', p_matricula_recibo_id: `rec-m-${sus}`, p_cancelar: [], p_auditoria: auditoria(sus), ...extra,
    });
    const cuenta = async (tabla: string, col: string, val: string) =>
      (await admin.from(tabla).select('id', { count: 'exact', head: true }).eq(col, val)).count;

    // 1) Primer plan de pago: alta + recibo + matrícula + auditoría.
    const a = idUnico('sus');
    const r1 = await asignar(a);
    assert.ok(!r1.error, r1.error?.message);
    assert.equal(Number((r1.data as { importe_matricula: number }).importe_matricula), 15);
    assert.equal(await cuenta('suscripciones', 'id', a), 1);
    assert.equal(await cuenta('recibos', 'id', `rec-c-${a}`), 1);
    assert.equal(await cuenta('recibos', 'id', `rec-m-${a}`), 1);
    assert.equal(await cuenta('auditoria_estudio', 'fila_id', a), 1);

    // 2) Segundo plan: sin matrícula; y eximirla ya no tiene sentido.
    const b = idUnico('sus');
    const r2 = await asignar(b, { p_cancelar: [] });
    assert.ok(!r2.error, r2.error?.message);
    assert.equal(Number((r2.data as { importe_matricula: number }).importe_matricula), 0);
    const c = idUnico('sus');
    const r3 = await asignar(c, { p_matricula: 'EXIMIR', p_auditoria: auditoria(c, 'MATRICULA_EXIMIDA') });
    assert.match(r3.error?.message ?? '', /NADA_QUE_EXIMIR/);
    assert.equal(await cuenta('suscripciones', 'id', c), 0, 'sin exención no hay alta');
    assert.equal(await cuenta('auditoria_estudio', 'fila_id', c), 0, 'ni su auditoría');

    // 3) Dar de baja un bono con saldo: se rechaza y no queda NADA del alta nueva.
    const d = idUnico('sus');
    const r4 = await asignar(d, { p_cancelar: [a] });
    assert.match(r4.error?.message ?? '', /SALDO_EN_PLAN_ANTERIOR/);
    assert.equal(await cuenta('suscripciones', 'id', d), 0);
    assert.equal(await cuenta('recibos', 'id', `rec-c-${d}`), 0);
    const { data: sigue } = await admin.from('suscripciones').select('estado').eq('id', a).single();
    assert.equal(sigue?.estado, 'ACTIVA');

    // 4) Auditoría de otra fila o rota: no se guarda el alta.
    const e = idUnico('sus');
    assert.ok((await asignar(e, { p_auditoria: auditoria('otra') })).error);
    assert.ok((await asignar(e, { p_auditoria: { ...auditoria(e), columna_que_no_existe: 1 } })).error);
    assert.equal(await cuenta('suscripciones', 'id', e), 0);
    assert.equal(await cuenta('recibos', 'id', `rec-c-${e}`), 0);

    // 5) El navegador no puede llamarla.
    const f = idUnico('sus');
    const r5 = await studio.comoPropietaria.rpc('asignar_plan_completo', {
      p_studio_id: studio.studioId, p_socio_id: socio, p_suscripcion: fila(f), p_recibo_cuota: null,
      p_matricula: 'NO', p_matricula_recibo_id: `rec-m-${f}`, p_cancelar: [], p_auditoria: auditoria(f),
    });
    assert.ok(r5.error);
    assert.equal(await cuenta('suscripciones', 'id', f), 0);
  });
});

test('asignar_plan_completo: con una cortesía previa, el primer plan de pago SÍ lleva matrícula', async () => {
  await conEstudio(async studio => {
    const plan = idUnico('plan');
    await admin.from('planes_tarifa').insert({ id: plan, studio_id: studio.studioId, nombre: 'Bono 5', precio: 60, tipo: 'BONO', activo: true, sesiones: 5, matricula: 15 });
    const socio = await crearSocia(admin, studio.studioId);
    const base = (id: string, cortesia: boolean) => ({
      p_studio_id: studio.studioId, p_socio_id: socio,
      p_suscripcion: { id, studio_id: studio.studioId, socio_id: socio, plan_id: plan, estado: 'ACTIVA', fecha_inicio: hoy(), sesiones_restantes: 5, es_cortesia: cortesia, baja_al_vencer: false },
      p_recibo_cuota: null, p_matricula: cortesia ? 'NO' : 'COBRAR_SI_TOCA', p_matricula_recibo_id: `rec-m-${id}`, p_cancelar: [],
      p_auditoria: { studio_id: studio.studioId, actor_uid: studio.authUserId, actor_rol: 'PROPIETARIO', origen: 'servidor', tabla: 'suscripciones', fila_id: id, operacion: 'INSERT', socio_id: socio, contexto: { accion: cortesia ? 'CORTESIA_ASIGNADA' : 'PLAN_ASIGNADO' } },
    });
    const regalo = idUnico('sus');
    const r1 = await admin.rpc('asignar_plan_completo', base(regalo, true));
    assert.ok(!r1.error, r1.error?.message);
    assert.equal(Number((r1.data as { importe_matricula: number }).importe_matricula), 0, 'la cortesía no la cobra');
    const pago = idUnico('sus');
    const r2 = await admin.rpc('asignar_plan_completo', base(pago, false));
    assert.ok(!r2.error, r2.error?.message);
    assert.equal(Number((r2.data as { importe_matricula: number }).importe_matricula), 15, 'el primer plan de pago sí');
  });
});

test('asignar_plan_completo: respeta el cupo de altas de la tarifa y un reintento con bajas responde DUPLICADO sin repetir nada', async () => {
  await conEstudio(async studio => {
    const plan = idUnico('plan');
    assert.ok(!(await admin.from('planes_tarifa').insert({ id: plan, studio_id: studio.studioId, nombre: 'Mix 4', precio: 69, tipo: 'MENSUAL', activo: true, periodicidad_meses: 1, max_altas_activas: 1 })).error);
    const suelto = idUnico('plan');
    assert.ok(!(await admin.from('planes_tarifa').insert({ id: suelto, studio_id: studio.studioId, nombre: 'Mensual libre', precio: 50, tipo: 'MENSUAL', activo: true, periodicidad_meses: 1 })).error);
    const llamada = (socio: string, sus: string, planId: string, cancelar: string[] = []) => admin.rpc('asignar_plan_completo', {
      p_studio_id: studio.studioId, p_socio_id: socio,
      p_suscripcion: { id: sus, studio_id: studio.studioId, socio_id: socio, plan_id: planId, estado: 'ACTIVA', fecha_inicio: hoy(), es_cortesia: false, baja_al_vencer: false },
      p_recibo_cuota: { id: `rec-c-${sus}`, studio_id: studio.studioId, socio_id: socio, suscripcion_id: sus, concepto: 'Cuota', importe: 50, estado: 'PENDIENTE', fecha_vencimiento: hoy() },
      p_matricula: 'COBRAR_SI_TOCA', p_matricula_recibo_id: `rec-m-${sus}`, p_cancelar: cancelar,
      p_auditoria: { studio_id: studio.studioId, actor_uid: studio.authUserId, actor_rol: 'PROPIETARIO', origen: 'servidor', tabla: 'suscripciones', fila_id: sus, operacion: 'INSERT', socio_id: socio, contexto: { accion: 'PLAN_ASIGNADO' } },
    });
    const cuenta = async (tabla: string, col: string, val: string) =>
      (await admin.from(tabla).select('id', { count: 'exact', head: true }).eq(col, val)).count;

    // Cupo: la única plaza la ocupa Ana; Bea no entra y no queda nada suyo.
    const ana = await crearSocia(admin, studio.studioId);
    const bea = await crearSocia(admin, studio.studioId);
    const s1 = idUnico('sus');
    const r1 = await llamada(ana, s1, plan);
    assert.ok(!r1.error, r1.error?.message);
    const s2 = idUnico('sus');
    const r2 = await llamada(bea, s2, plan);
    assert.match(r2.error?.message ?? '', /CUPO_ALTAS_LLENO/);
    assert.equal(await cuenta('suscripciones', 'id', s2), 0);
    assert.equal(await cuenta('recibos', 'id', `rec-c-${s2}`), 0);

    // Reintento de un cambio (se da de baja la cuota de Ana): la segunda llamada es DUPLICADO.
    const s3 = idUnico('sus');
    const r3 = await llamada(ana, s3, suelto, [s1]);
    assert.ok(!r3.error, r3.error?.message);
    const r4 = await llamada(ana, s3, suelto, [s1]);
    assert.equal(r4.error?.code, '23505', r4.error?.message);
    assert.equal(await cuenta('recibos', 'id', `rec-c-${s3}`), 1, 'un solo recibo de cuota');
    assert.equal(await cuenta('auditoria_estudio', 'fila_id', s3), 1, 'una sola auditoría');
    // Y con la plaza liberada por el cambio, Bea ya entra.
    const s5 = idUnico('sus');
    const r5 = await llamada(bea, s5, plan);
    assert.ok(!r5.error, r5.error?.message);
  });
});

test('asignar_plan_completo: lo que se da de baja lo decide la base; ni cuotas de Stripe, ni matrícula «NO» sin cortesía, ni ids de otro estudio', async () => {
  await conEstudio(async studio => {
    const cuota = idUnico('plan');
    assert.ok(!(await admin.from('planes_tarifa').insert({ id: cuota, studio_id: studio.studioId, nombre: 'Mensual', precio: 50, tipo: 'MENSUAL', activo: true, periodicidad_meses: 1 })).error);
    const socio = await crearSocia(admin, studio.studioId);
    const args = (st: StudioFixture, soc: string, sus: string, o: { cancelar?: string[]; cortesia?: boolean; matricula?: string } = {}) => ({
      p_studio_id: st.studioId, p_socio_id: soc,
      p_suscripcion: { id: sus, studio_id: st.studioId, socio_id: soc, plan_id: cuota, estado: 'ACTIVA', fecha_inicio: hoy(), es_cortesia: o.cortesia ?? false, baja_al_vencer: false },
      p_recibo_cuota: o.cortesia ? null : { id: `rec-c-${sus}`, studio_id: st.studioId, socio_id: soc, suscripcion_id: sus, concepto: 'Cuota', importe: 50, estado: 'PENDIENTE', fecha_vencimiento: hoy() },
      p_matricula: o.matricula ?? (o.cortesia ? 'NO' : 'COBRAR_SI_TOCA'), p_matricula_recibo_id: `rec-m-${sus}`, p_cancelar: o.cancelar ?? [],
      p_auditoria: { studio_id: st.studioId, actor_uid: st.authUserId, actor_rol: 'PROPIETARIO', origen: 'servidor', tabla: 'suscripciones', fila_id: sus, operacion: 'INSERT', socio_id: soc, contexto: { accion: 'PLAN_ASIGNADO' } },
    });
    const cuenta = async (tabla: string, col: string, val: string) =>
      (await admin.from(tabla).select('id', { count: 'exact', head: true }).eq(col, val)).count;

    const a = idUnico('sus');
    const r1 = await admin.rpc('asignar_plan_completo', args(studio, socio, a));
    assert.ok(!r1.error, r1.error?.message);

    // Ficha desfasada: pide no dar de baja su cuota activa → dos cuotas activas. No.
    const b = idUnico('sus');
    const r2 = await admin.rpc('asignar_plan_completo', args(studio, socio, b, { cancelar: [] }));
    assert.match(r2.error?.message ?? '', /PLAN_ANTERIOR_CAMBIADO/);
    assert.equal(await cuenta('suscripciones', 'id', b), 0);
    assert.equal(await cuenta('recibos', 'id', `rec-c-${b}`), 0);

    // Una cuota que cobra Stripe no se cancela aquí (Stripe seguiría cobrando).
    assert.ok(!(await admin.from('suscripciones').update({ stripe_subscription_id: 'sub_ficticia_123' }).eq('id', a)).error);
    const r3 = await admin.rpc('asignar_plan_completo', args(studio, socio, b, { cancelar: [a] }));
    assert.match(r3.error?.message ?? '', /CUOTA_STRIPE/);
    const { data: sigue } = await admin.from('suscripciones').select('estado').eq('id', a).single();
    assert.equal(sigue?.estado, 'ACTIVA');
    assert.ok(!(await admin.from('suscripciones').update({ stripe_subscription_id: null }).eq('id', a)).error);

    // La matrícula «NO» es solo de una cortesía (y una cortesía siempre «NO»).
    const r4 = await admin.rpc('asignar_plan_completo', args(studio, socio, b, { cancelar: [a], matricula: 'NO' }));
    assert.equal(r4.error?.code, '22023', r4.error?.message);
    assert.match(r4.error?.message ?? '', /modo de matrícula no válido/);
    const r5 = await admin.rpc('asignar_plan_completo', args(studio, socio, b, { cancelar: [a], cortesia: true, matricula: 'COBRAR_SI_TOCA' }));
    assert.equal(r5.error?.code, '22023', r5.error?.message);
    assert.match(r5.error?.message ?? '', /modo de matrícula no válido/);
    assert.equal(await cuenta('suscripciones', 'id', b), 0);

    // Un id que ya existe en OTRO estudio no es un reintento: ni DUPLICADO ni nada guardado.
    const otro = await crearStudioConPropietaria(admin);
    try {
      const socioOtro = await crearSocia(admin, otro.studioId);
      const r6 = await admin.rpc('asignar_plan_completo', args(otro, socioOtro, a));
      assert.ok(r6.error);
      assert.notEqual(r6.error?.code, '23505', 'no revela que ese id existe en otro estudio');
    } finally {
      await admin.from('socios').delete().eq('studio_id', otro.studioId);
      await limpiarFixtures(admin, [otro]);
    }

    // Y lo correcto sí entra: da de baja exactamente su cuota activa.
    const r7 = await admin.rpc('asignar_plan_completo', args(studio, socio, b, { cancelar: [a] }));
    assert.ok(!r7.error, r7.error?.message);
  });
});

test('cambiar_cuota_al_renovar: una cortesía no se cambia a una cuota de pago heredando su periodo', async () => {
  await conEstudio(async studio => {
    const mk = async (precio: number) => {
      const id = idUnico('plan');
      assert.ok(!(await admin.from('planes_tarifa').insert({ id, studio_id: studio.studioId, nombre: `Mensual ${precio}`, precio, tipo: 'MENSUAL', activo: true, periodicidad_meses: 1 })).error);
      return id;
    };
    const actual = await mk(60);
    const nuevo = await mk(50);
    const socio = await crearSocia(admin, studio.studioId);
    const sus = idUnico('sus');
    const fin = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    assert.ok(!(await admin.from('suscripciones').insert({ id: sus, studio_id: studio.studioId, socio_id: socio, plan_id: actual, estado: 'ACTIVA', fecha_inicio: hoy(), fecha_fin: fin, es_cortesia: true })).error);
    const r = await admin.rpc('cambiar_cuota_al_renovar', {
      p_studio_id: studio.studioId, p_socio_id: socio, p_sus_actual_id: sus, p_plan_nuevo_id: nuevo, p_hoy: hoy(), p_fecha_fin_esperada: fin,
    });
    assert.match(r.error?.message ?? '', /la cuota es una cortesía/);
    const { data } = await admin.from('suscripciones').select('estado').eq('id', sus).single();
    assert.equal(data?.estado, 'ACTIVA');
  });
});

test('recepción (aunque el estudio le conceda dar cortesías) no crea planes ni toca una cortesía saltándose el servidor', async () => {
  await conEstudio(async studio => {
    assert.ok(!(await admin.from('studios').update({ recepcion_da_cortesias: true }).eq('id', studio.studioId)).error);
    const recepcion = await crearInstructora(admin, studio.studioId, 'RECEPCION');
    try {
      const socio = await crearSocia(admin, studio.studioId);
      const p = await plan(studio.studioId);
      const otro = await plan(studio.studioId);
      // Ni un plan de pago sin recibo, ni una cortesía sin motivo ni auditoría.
      for (const es_cortesia of [false, true]) {
        const id = idUnico('sus');
        const r = await recepcion.comoInstructora.from('suscripciones').insert({
          id, studio_id: studio.studioId, socio_id: socio, plan_id: p, estado: 'ACTIVA', fecha_inicio: hoy(), sesiones_restantes: 10, es_cortesia,
        });
        assert.ok(r.error, `recepción no debe insertar suscripciones (es_cortesia=${es_cortesia})`);
        const { count } = await admin.from('suscripciones').select('id', { count: 'exact', head: true }).eq('id', id);
        assert.equal(count, 0);
      }
      // Ni la llamada a la transacción del alta (solo el servidor).
      const f = idUnico('sus');
      const rpc = await recepcion.comoInstructora.rpc('asignar_plan_completo', {
        p_studio_id: studio.studioId, p_socio_id: socio,
        p_suscripcion: { id: f, studio_id: studio.studioId, socio_id: socio, plan_id: p, estado: 'ACTIVA', fecha_inicio: hoy(), sesiones_restantes: 10, es_cortesia: false, baja_al_vencer: false },
        p_recibo_cuota: null, p_matricula: 'COBRAR_SI_TOCA', p_matricula_recibo_id: `rec-m-${f}`, p_cancelar: [],
        p_auditoria: { studio_id: studio.studioId, actor_uid: recepcion.authUserId, actor_rol: 'RECEPCION', origen: 'servidor', tabla: 'suscripciones', fila_id: f, operacion: 'INSERT', socio_id: socio, contexto: { accion: 'PLAN_ASIGNADO' } },
      });
      assert.ok(rpc.error, 'recepción no llama a asignar_plan_completo');
      // Una cortesía dada por el servidor: recepción no la alarga ni le cambia el plan.
      const regalo = idUnico('sus');
      assert.ok(!(await admin.from('suscripciones').insert({ id: regalo, studio_id: studio.studioId, socio_id: socio, plan_id: p, estado: 'ACTIVA', fecha_inicio: hoy(), fecha_fin: hoy(), sesiones_restantes: 10, es_cortesia: true })).error);
      const alargar = await recepcion.comoInstructora.from('suscripciones').update({ fecha_fin: new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10) }).eq('id', regalo);
      assert.match(alargar.error?.message ?? '', /CORTESIA_NO_SE_RENUEVA/);
      const cambiar = await recepcion.comoInstructora.from('suscripciones').update({ plan_id: otro }).eq('id', regalo);
      assert.match(cambiar.error?.message ?? '', /CORTESIA_NO_SE_RENUEVA|SUSCRIPCION_SOLO_SERVIDOR/);
      // Acortarla sí (es renunciar a días regalados).
      assert.ok(!(await admin.from('suscripciones').update({ fecha_fin: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10) }).eq('id', regalo)).error);
      const acortar = await recepcion.comoInstructora.from('suscripciones').update({ fecha_fin: hoy() }).eq('id', regalo);
      assert.ok(!acortar.error, acortar.error?.message);
    } finally {
      await admin.from('instructores').delete().eq('auth_user_id', recepcion.authUserId);
      await admin.auth.admin.deleteUser(recepcion.authUserId);
    }
  });
});

test('asignar_plan_completo: con una cuota mensual PAUSADA no se asigna otra mensual (al reanudar serían dos)', async () => {
  await conEstudio(async studio => {
    const cuota = idUnico('plan');
    assert.ok(!(await admin.from('planes_tarifa').insert({ id: cuota, studio_id: studio.studioId, nombre: 'Mensual', precio: 50, tipo: 'MENSUAL', activo: true, periodicidad_meses: 1 })).error);
    const socio = await crearSocia(admin, studio.studioId);
    const pausada = idUnico('sus');
    assert.ok(!(await admin.from('suscripciones').insert({ id: pausada, studio_id: studio.studioId, socio_id: socio, plan_id: cuota, estado: 'PAUSADA', fecha_inicio: hoy(), fecha_fin: hoy() })).error);
    const sus = idUnico('sus');
    const r = await admin.rpc('asignar_plan_completo', {
      p_studio_id: studio.studioId, p_socio_id: socio,
      p_suscripcion: { id: sus, studio_id: studio.studioId, socio_id: socio, plan_id: cuota, estado: 'ACTIVA', fecha_inicio: hoy(), es_cortesia: false, baja_al_vencer: false },
      p_recibo_cuota: { id: `rec-c-${sus}`, studio_id: studio.studioId, socio_id: socio, suscripcion_id: sus, concepto: 'Cuota', importe: 50, estado: 'PENDIENTE', fecha_vencimiento: hoy() },
      p_matricula: 'COBRAR_SI_TOCA', p_matricula_recibo_id: `rec-m-${sus}`, p_cancelar: [],
      p_auditoria: { studio_id: studio.studioId, actor_uid: studio.authUserId, actor_rol: 'PROPIETARIO', origen: 'servidor', tabla: 'suscripciones', fila_id: sus, operacion: 'INSERT', socio_id: socio, contexto: { accion: 'PLAN_ASIGNADO' } },
    });
    assert.match(r.error?.message ?? '', /CUOTA_PAUSADA/);
    const { count } = await admin.from('suscripciones').select('id', { count: 'exact', head: true }).eq('id', sus);
    assert.equal(count, 0);
  });
});

test('panel (JWT del personal): una suscripción que existe no cambia de clienta ni plan, no gana sesiones, su fecha queda en plazo y no se reactiva una segunda cuota', async () => {
  await conEstudio(async studio => {
    const recepcion = await crearInstructora(admin, studio.studioId, 'RECEPCION');
    try {
      const bono = await plan(studio.studioId);
      const cuota = idUnico('plan');
      assert.ok(!(await admin.from('planes_tarifa').insert({ id: cuota, studio_id: studio.studioId, nombre: 'Mensual', precio: 50, tipo: 'MENSUAL', activo: true, periodicidad_meses: 1 })).error);
      const socio = await crearSocia(admin, studio.studioId);
      const otraSocia = await crearSocia(admin, studio.studioId);
      const fin = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
      const b = idUnico('sus');
      assert.ok(!(await admin.from('suscripciones').insert({ id: b, studio_id: studio.studioId, socio_id: socio, plan_id: bono, estado: 'ACTIVA', fecha_inicio: hoy(), fecha_fin: fin, sesiones_restantes: 3 })).error);
      const yo = recepcion.comoInstructora;
      for (const cambio of [{ socio_id: otraSocia }, { plan_id: cuota }, { fecha_inicio: '2020-01-01' }, { stripe_subscription_id: 'sub_ficticia_1' }, { sesiones_restantes: 10 }]) {
        const r = await yo.from('suscripciones').update(cambio).eq('id', b);
        assert.match(r.error?.message ?? '', /SUSCRIPCION_SOLO_SERVIDOR/, JSON.stringify(cambio));
      }
      assert.match((await yo.from('suscripciones').update({ fecha_fin: '2099-01-01' }).eq('id', b)).error?.message ?? '', /FECHA_FUERA_DE_PLAZO/);
      // Lo que sí hace la ficha: gastar una sesión, mover la fecha en plazo, cancelar.
      assert.ok(!(await yo.from('suscripciones').update({ sesiones_restantes: 2 }).eq('id', b)).error);
      assert.ok(!(await yo.from('suscripciones').update({ fecha_fin: hoy() }).eq('id', b)).error);
      assert.ok(!(await yo.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', b)).error);
      // «Reactivar» un bono: vuelve con las sesiones de su plan, no con más.
      assert.match((await yo.from('suscripciones').update({ estado: 'ACTIVA', sesiones_restantes: 11 }).eq('id', b)).error?.message ?? '', /SUSCRIPCION_SOLO_SERVIDOR/);
      assert.ok(!(await yo.from('suscripciones').update({ estado: 'ACTIVA', sesiones_restantes: 10, fecha_fin: fin }).eq('id', b)).error);
      // Reactivar una cuota mensual con otra activa: no.
      const vieja = idUnico('sus');
      const activa = idUnico('sus');
      assert.ok(!(await admin.from('suscripciones').insert([
        { id: vieja, studio_id: studio.studioId, socio_id: socio, plan_id: cuota, estado: 'CANCELADA', fecha_inicio: hoy(), fecha_fin: hoy() },
        { id: activa, studio_id: studio.studioId, socio_id: socio, plan_id: cuota, estado: 'ACTIVA', fecha_inicio: hoy(), fecha_fin: fin },
      ])).error);
      assert.match((await yo.from('suscripciones').update({ estado: 'ACTIVA', fecha_fin: fin }).eq('id', vieja)).error?.message ?? '', /CUOTA_DUPLICADA/);
      const { data } = await admin.from('suscripciones').select('estado').eq('id', vieja).single();
      assert.equal(data?.estado, 'CANCELADA');
    } finally {
      await admin.from('instructores').delete().eq('auth_user_id', recepcion.authUserId);
      await admin.auth.admin.deleteUser(recepcion.authUserId);
    }
  });
});

test('asignar_plan_completo: una venta de la Caja con un plan aún sin entregar ya decidió la matrícula (no se cobra dos veces)', async () => {
  await conEstudio(async studio => {
    const socio = await crearSocia(admin, studio.studioId);
    const p = await plan(studio.studioId);
    const pres = await presupuesto(studio, socio, p);
    const total = leerPresupuesto(pres.error?.message ?? '')?.total;
    assert.ok(total, pres.error?.message);
    const venta = idUnico('vpos');
    const v = await admin.rpc('registrar_venta_pos', {
      p_venta_id: venta, p_studio_id: studio.studioId, p_socio_id: socio,
      p_lineas: [{ tipo: 'PLAN', referenciaId: p, cantidad: 1 }],
      p_descuento_tipo: null, p_descuento_valor: null, p_codigo_descuento_id: null,
      p_metodo_pago: 'TARJETA', p_caja_id: null, p_vendido_por: studio.authUserId, p_vendido_por_nombre: 'Prueba',
      p_efectivo_recibido: null, p_idempotencia_clave: null, p_estado_inicial: 'PENDIENTE_PAGO', p_notas: null,
      p_total_esperado: total, p_solo_calcular: false,
    });
    try {
      assert.ok(!v.error, v.error?.message);
      const sus = idUnico('sus');
      const r = await admin.rpc('asignar_plan_completo', {
        p_studio_id: studio.studioId, p_socio_id: socio,
        p_suscripcion: { id: sus, studio_id: studio.studioId, socio_id: socio, plan_id: p, estado: 'ACTIVA', fecha_inicio: hoy(), sesiones_restantes: 10, es_cortesia: false, baja_al_vencer: false },
        p_recibo_cuota: { id: `rec-c-${sus}`, studio_id: studio.studioId, socio_id: socio, suscripcion_id: sus, concepto: 'Bono 10', importe: 80, estado: 'PENDIENTE', fecha_vencimiento: hoy() },
        p_matricula: 'COBRAR_SI_TOCA', p_matricula_recibo_id: `rec-m-${sus}`, p_cancelar: [],
        p_auditoria: { studio_id: studio.studioId, actor_uid: studio.authUserId, actor_rol: 'PROPIETARIO', origen: 'servidor', tabla: 'suscripciones', fila_id: sus, operacion: 'INSERT', socio_id: socio, contexto: { accion: 'PLAN_ASIGNADO' } },
      });
      assert.ok(!r.error, r.error?.message);
      assert.equal(Number((r.data as { importe_matricula: number }).importe_matricula), 0, 'la matrícula ya va en la venta de la Caja');
    } finally {
      await admin.from('ventas_pos_lineas').delete().eq('venta_id', venta);
      await admin.from('ventas_pos').delete().eq('id', venta);
    }
  });
});
