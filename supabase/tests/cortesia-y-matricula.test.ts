// Cortesías y matrícula (migr 20261219180000), contra una base de datos real:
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
    assert.match(ins.error.message, /CORTESIA_SOLO_SERVIDOR/);

    // Una normal sí la crea; pero no puede convertirla en cortesía (ni al revés).
    const ok = await studio.comoPropietaria.from('suscripciones').insert({
      id, studio_id: studio.studioId, socio_id: socio, plan_id: p, estado: 'ACTIVA', fecha_inicio: hoy(),
    });
    assert.ok(!ok.error, ok.error?.message);
    const upd = await studio.comoPropietaria.from('suscripciones').update({ es_cortesia: true }).eq('id', id);
    assert.ok(upd.error, 'cambiar la marca desde el navegador debe fallar');
    const { data } = await admin.from('suscripciones').select('es_cortesia').eq('id', id).single();
    assert.equal(data?.es_cortesia, false);

    // El servidor (service_role) sí.
    const srv = await admin.from('suscripciones').update({ es_cortesia: true }).eq('id', id);
    assert.ok(!srv.error, srv.error?.message);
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
