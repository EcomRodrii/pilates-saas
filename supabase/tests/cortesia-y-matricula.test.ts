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

// Migr 20261219200000: alta y auditoría en UNA transacción (o las dos, o ninguna).
test('insertar_suscripcion_con_auditoria: guarda alta y auditoría juntas; si la auditoría no encaja, no guarda el alta', async () => {
  await conEstudio(async studio => {
    const plan = idUnico('plan');
    const { error: ep } = await admin.from('planes_tarifa').insert({ id: plan, studio_id: studio.studioId, nombre: 'Bono 5', precio: 60, tipo: 'BONO', activo: true, sesiones: 5, matricula: 15 });
    assert.ok(!ep, ep?.message);
    const socio = await crearSocia(admin, studio.studioId);
    const fila = (id: string) => ({ id, studio_id: studio.studioId, socio_id: socio, plan_id: plan, estado: 'ACTIVA', fecha_inicio: hoy(), fecha_fin: null, sesiones_restantes: 5, es_cortesia: false, baja_al_vencer: false });
    const auditoria = (filaId: string) => ({
      studio_id: studio.studioId, actor_uid: studio.authUserId, actor_rol: 'PROPIETARIO', origen: 'servidor', tabla: 'suscripciones', fila_id: filaId,
      operacion: 'INSERT', socio_id: socio, cambios: null, contexto: { accion: 'MATRICULA_EXIMIDA', motivo_exencion: 'Prueba ficticia' }, antes: null, despues: null, motivo: null,
    });

    const buena = idUnico('sus');
    const r1 = await admin.rpc('insertar_suscripcion_con_auditoria', { p_suscripcion: fila(buena), p_auditoria: auditoria(buena) });
    assert.ok(!r1.error, r1.error?.message);
    const { count: altas } = await admin.from('suscripciones').select('id', { count: 'exact', head: true }).eq('id', buena);
    const { count: apuntes } = await admin.from('auditoria_estudio').select('id', { count: 'exact', head: true }).eq('studio_id', studio.studioId).eq('fila_id', buena);
    assert.equal(altas, 1);
    assert.equal(apuntes, 1);

    // Auditoría de otra fila: falla y el alta NO queda.
    const mala = idUnico('sus');
    const r2 = await admin.rpc('insertar_suscripcion_con_auditoria', { p_suscripcion: fila(mala), p_auditoria: auditoria('otra') });
    assert.ok(r2.error);
    const { count: sinAlta } = await admin.from('suscripciones').select('id', { count: 'exact', head: true }).eq('id', mala);
    assert.equal(sinAlta, 0);

    // Auditoría que la tabla rechaza (columna inexistente): tampoco queda el alta.
    const rota = idUnico('sus');
    const r3 = await admin.rpc('insertar_suscripcion_con_auditoria', { p_suscripcion: fila(rota), p_auditoria: { ...auditoria(rota), columna_que_no_existe: 1 } });
    assert.ok(r3.error);
    const { count: sinAlta2 } = await admin.from('suscripciones').select('id', { count: 'exact', head: true }).eq('id', rota);
    assert.equal(sinAlta2, 0);

    // El navegador no puede llamarla.
    const r4 = await studio.comoPropietaria.rpc('insertar_suscripcion_con_auditoria', { p_suscripcion: fila(idUnico('sus')), p_auditoria: auditoria('x') });
    assert.ok(r4.error);
  });
});
