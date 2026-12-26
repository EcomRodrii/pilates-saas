import { test } from 'node:test';
import assert from 'node:assert/strict';
import { confirmarCobro } from '../../lib/billing/confirmar-cobro.ts';
import { clienteAdminLocal, crearStudioConPropietaria, crearSocia, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
let n = 0;
const id = (p: string) => `${p}-cdbaja-${process.pid}-${Date.now()}-${++n}`;
const dia = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);

// Falla del todo la diferencia: `volver_al_plan_anterior` (migr 20261226200000).

type Caso = { studioId: string; socio: string; actual: string; recibo: string; origen: string; destino: string };
async function montar(cuerpo: (c: Caso) => Promise<void>) {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const origen = id('plan-origen');
    const destino = id('plan-destino');
    const { error: ep } = await admin.from('planes_tarifa').insert([
      { id: origen, studio_id: studio.studioId, nombre: 'Esencial', precio: 49, tipo: 'MENSUAL', activo: true },
      { id: destino, studio_id: studio.studioId, nombre: 'Premium', precio: 69, tipo: 'MENSUAL', activo: true },
    ]);
    assert.ok(!ep, ep?.message);
    const socio = await crearSocia(admin, studio.studioId);
    const actual = id('sus-actual');
    const { error } = await admin.from('suscripciones').insert({
      id: actual, studio_id: studio.studioId, socio_id: socio, plan_id: origen, estado: 'ACTIVA',
      fecha_inicio: dia(-10), fecha_fin: dia(20),
    });
    assert.ok(!error, error?.message);
    const r = await admin.rpc('cambiar_cuota_con_diferencia', {
      p_studio_id: studio.studioId, p_socio_id: socio, p_sus_actual_id: actual, p_plan_nuevo_id: destino,
      p_importe: 13.33, p_concepto: 'Cambio de cuota', p_hoy: dia(0), p_fecha_fin_esperada: dia(20),
    });
    assert.ok(!r.error, r.error?.message);
    await cuerpo({ studioId: studio.studioId, socio, actual, recibo: `rec-camb-${actual}`, origen, destino });
  } finally {
    for (const tabla of ['reservas', 'sesiones', 'plan_tipos_clase', 'tipos_clase', 'salas', 'instructores']) {
      await admin.from(tabla).delete().eq('studio_id', studio.studioId);
    }
    await admin.from('recibos').delete().eq('studio_id', studio.studioId);
    await admin.from('suscripciones').delete().eq('studio_id', studio.studioId);
    await admin.from('planes_tarifa').delete().eq('studio_id', studio.studioId);
    await admin.from('socios').delete().eq('studio_id', studio.studioId);
    await limpiarFixtures(admin, [studio]);
  }
}

const volver = (studioId: string, recibo: string) =>
  admin.rpc('volver_al_plan_anterior', { p_studio_id: studioId, p_recibo_id: recibo });
const fallar = async (recibo: string) => {
  const { error } = await admin.from('recibos').update({ estado: 'FALLIDO' }).eq('id', recibo);
  assert.ok(!error, error?.message);
};

const fila = async (sus: string) =>
  (await admin.from('suscripciones').select('estado, plan_id, fecha_fin').eq('id', sus).single()).data;
const ocupadas = async (plan: string, studioId: string) => {
  const { data, error } = await admin.rpc('tarifa_altas_ocupacion', { p_plan_id: plan, p_studio_id: studioId });
  assert.ok(!error, error?.message);
  const o = (data as { vigentes: number; reservadas: number }[])[0];
  return o.vigentes + o.reservadas;
};

test('la plaza del plan anterior sigue guardada mientras la diferencia no está cobrada', async () => {
  await montar(async ({ studioId, origen, destino, recibo }) => {
    assert.equal(await ocupadas(origen, studioId), 1);
    assert.equal(await ocupadas(destino, studioId), 1);
    await admin.from('recibos').update({ estado: 'COBRADO' }).eq('id', recibo);
    assert.equal(await ocupadas(origen, studioId), 0);
  });
});

test('diferencia fallida: la misma cuota recupera el plan anterior; repetido y a la vez no cambia nada', async () => {
  await montar(async ({ studioId, actual, recibo, origen }) => {
    await fallar(recibo);
    const [a, b] = await Promise.all([volver(studioId, recibo), volver(studioId, recibo)]);
    assert.ok(!a.error && !b.error, a.error?.message ?? b.error?.message);
    assert.deepEqual([a.data.ya_hecho, b.data.ya_hecho].sort(), [false, true]);
    const viva = await fila(`sus-camb-${actual}`);
    assert.deepEqual([viva?.estado, viva?.plan_id, viva?.fecha_fin], ['ACTIVA', origen, dia(20)]);
    assert.equal((await fila(actual))?.estado, 'CANCELADA');
    assert.equal(await ocupadas(origen, studioId), 1);
    assert.equal((await volver(studioId, recibo)).data.ya_hecho, true);
  });
});

test('pago tardío tras anular: el recibo sigue anulado y el plan no sube', async () => {
  await montar(async ({ studioId, actual, recibo, origen }) => {
    await fallar(recibo);
    await volver(studioId, recibo);
    assert.equal((await volver(studioId, recibo)).data.ya_hecho, true);
    const { data: rec } = await admin.from('recibos').select('estado').eq('id', recibo).single();
    assert.equal(rec?.estado, 'ANULADO');
    assert.equal((await fila(`sus-camb-${actual}`))?.plan_id, origen);
  });
});

test('cambios intermedios: cobro abierto, cuota cancelada o recibo sin fallar no tocan nada', async () => {
  await montar(async ({ studioId, actual, recibo, destino }) => {
    assert.equal((await volver(studioId, recibo)).data.motivo, 'no_aplica');
    await fallar(recibo);
    await admin.from('recibos').update({ checkout_session_id: 'cs_test_ficticia' }).eq('id', recibo);
    assert.equal((await volver(studioId, recibo)).data.motivo, 'cobro_en_curso');
    await admin.from('recibos').update({ checkout_session_id: null }).eq('id', recibo);
    await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', `sus-camb-${actual}`);
    assert.equal((await volver(studioId, recibo)).data.motivo, 'cambio_posterior');
    assert.equal((await fila(`sus-camb-${actual}`))?.plan_id, destino);
  });
});

// Sesiones futuras dentro de la MISMA semana (lunes a viernes de la semana que viene) para que el tope semanal aplique.
const lunesQueViene = () => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7 || 7));
  d.setUTCHours(9, 0, 0, 0);
  return d;
};
async function reservar(c: Caso, tipo: string, dias: number, creadaHace: number) {
  const inicio = new Date(lunesQueViene().getTime() + dias * 86_400_000);
  const sesion = id('ses');
  const { error: es } = await admin.from('sesiones').insert({
    id: sesion, studio_id: c.studioId, tipo_clase_id: tipo,
    inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 3_600_000).toISOString(), aforo_maximo: 10,
  });
  assert.ok(!es, es?.message);
  const reserva = id('res');
  const { error } = await admin.from('reservas').insert({
    id: reserva, studio_id: c.studioId, sesion_id: sesion, socio_id: c.socio, estado: 'CONFIRMADA',
    creado_en: new Date(Date.now() - creadaHace * 60_000).toISOString(),
  });
  assert.ok(!error, error?.message);
  return reserva;
}

for (const tope of ['limite_semanal', 'limite_mensual'] as const) {
  test(`al volver, ${tope} del plan anterior conserva lo reservado antes y solo suelta el exceso`, async () => {
    await montar(async (c) => {
      const tipo = id('tipo');
      const { error: et } = await admin.from('tipos_clase').insert({ id: tipo, studio_id: c.studioId, nombre: 'Reformer' });
      assert.ok(!et, et?.message);
      const { error: ep } = await admin.from('planes_tarifa').update({ [tope]: 1 }).eq('id', c.origen);
      assert.ok(!ep, ep?.message);
      const primera = await reservar(c, tipo, 0, 60);
      const segunda = await reservar(c, tipo, 0.1, 30); // mismo día: nunca cruza de mes
      await fallar(c.recibo);
      const r = await volver(c.studioId, c.recibo);
      assert.ok(!r.error, r.error?.message);
      assert.deepEqual(r.data.reservas, [segunda]);
      assert.ok(!r.data.reservas.includes(primera));
    });
  });
}

test('pago que llega por el webhook después de anular: no cobra el recibo, no sube el plan y avisa', async () => {
  await montar(async (c) => {
    await fallar(c.recibo);
    await volver(c.studioId, c.recibo);
    const avisos: string[] = [];
    const r = await confirmarCobro(admin, {
      studioId: c.studioId, reciboId: c.recibo, metodo: 'TARJETA', origen: 'webhook',
      paymentIntentId: 'pi_ficticio_tardio', avisarSocia: false, facturaId: id('fac'),
    }, { avisarSobrante: async (_admin, p) => { avisos.push(p.pago); } });
    assert.equal(r.ok, false);
    assert.deepEqual(avisos, ['pi_ficticio_tardio']);
    const { data: rec } = await admin.from('recibos').select('estado').eq('id', c.recibo).single();
    assert.equal(rec?.estado, 'ANULADO');
    assert.equal((await fila(`sus-camb-${c.actual}`))?.plan_id, c.origen);
  });
});

test('aforo por calendario: los huecos del plan anterior siguen guardados hasta cobrar la diferencia', async () => {
  await montar(async (c) => {
    const [reformer, mat] = [id('tipo-ref'), id('tipo-mat')];
    const { error: et } = await admin.from('tipos_clase').insert([
      { id: reformer, studio_id: c.studioId, nombre: 'Reformer' }, { id: mat, studio_id: c.studioId, nombre: 'Mat' },
    ]);
    assert.ok(!et, et?.message);
    for (const [plan, tipo] of [[c.origen, reformer], [c.destino, mat]]) {
      const { error: ep } = await admin.from('planes_tarifa').update({ controla_capacidad: true, limite_mensual: 4 }).eq('id', plan);
      assert.ok(!ep, ep?.message);
      const { error: ec } = await admin.from('plan_tipos_clase').insert({ studio_id: c.studioId, plan_id: plan, tipo_clase_id: tipo });
      assert.ok(!ec, ec?.message);
    }
    for (const tipo of [reformer, mat]) await reservar(c, tipo, 0, 1);
    const demanda = async () => {
      const { data, error } = await admin.rpc('capacidad_ventana', { p_studio_id: c.studioId, p_desde: dia(0), p_hasta: dia(19) });
      assert.ok(!error, error?.message);
      return Object.fromEntries((data as { tipo_clase_id: string; demanda_solo_aqui: number }[]).map((f) => [f.tipo_clase_id, f.demanda_solo_aqui]));
    };
    const antes = await demanda();
    assert.ok(antes[reformer] > 0, 'reformer sigue guardado');
    assert.ok(antes[mat] > 0);
    await fallar(c.recibo);
    assert.ok((await demanda())[reformer] > 0);
    await volver(c.studioId, c.recibo);
    const despues = await demanda();
    assert.ok(despues[reformer] > 0);
    assert.equal(despues[mat], 0);
  });
});

test('con la renovación ya emitida y sin cobrar no se vuelve atrás', async () => {
  await montar(async (c) => {
    await fallar(c.recibo);
    const { data: base } = await admin.from('recibos').select('*').eq('id', c.recibo).single();
    const { error } = await admin.from('recibos').insert({
      ...(base as Record<string, unknown>), id: id('rec-renov'), estado: 'PENDIENTE', concepto: 'Renovación', es_renovacion: true,
    });
    assert.ok(!error, error?.message);
    assert.equal((await volver(c.studioId, c.recibo)).data.motivo, 'otro_cobro_pendiente');
    assert.equal((await fila(`sus-camb-${c.actual}`))?.plan_id, c.destino);
  });
});

test('la plaza guardada se libera al pagar la renovación del plan nuevo', async () => {
  await montar(async (c) => {
    await fallar(c.recibo);
    assert.equal(await ocupadas(c.origen, c.studioId), 1);
    const { data: base } = await admin.from('recibos').select('*').eq('id', c.recibo).single();
    const { error } = await admin.from('recibos').insert({
      ...(base as Record<string, unknown>), id: id('rec-renov'), estado: 'COBRADO', concepto: 'Renovación', es_renovacion: true,
    });
    assert.ok(!error, error?.message);
    assert.equal(await ocupadas(c.origen, c.studioId), 0);
  });
});

test('repasar una vuelta con la cuota ya cambiada no toca nada', async () => {
  await montar(async (c) => {
    await fallar(c.recibo);
    await volver(c.studioId, c.recibo);
    await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', `sus-camb-${c.actual}`);
    assert.equal((await volver(c.studioId, c.recibo)).data.motivo, 'cambio_posterior');
  });
});

test('con la renovación en vuelo y el periodo terminado, se espera', async () => {
  await montar(async (c) => {
    await fallar(c.recibo);
    const { data: base } = await admin.from('recibos').select('*').eq('id', c.recibo).single();
    const { error } = await admin.from('recibos').insert({
      ...(base as Record<string, unknown>), id: id('rec-renov'), estado: 'EN_CURSO', concepto: 'Renovación', es_renovacion: true,
    });
    assert.ok(!error, error?.message);
    await admin.from('suscripciones').update({ fecha_fin: dia(-1) }).eq('id', `sus-camb-${c.actual}`);
    assert.equal((await volver(c.studioId, c.recibo)).data.motivo, 'cobro_en_curso');
  });
});

test('con la renovación por confirmar (3DS) y el periodo terminado, se espera', async () => {
  await montar(async (c) => {
    await fallar(c.recibo);
    const { data: base } = await admin.from('recibos').select('*').eq('id', c.recibo).single();
    const { error } = await admin.from('recibos').insert({
      ...(base as Record<string, unknown>), id: id('rec-renov'), estado: 'PENDIENTE', concepto: 'Renovación', es_renovacion: true,
      confirmacion_pendiente_desde: new Date().toISOString(),
    });
    assert.ok(!error, error?.message);
    await admin.from('suscripciones').update({ fecha_fin: dia(-1) }).eq('id', `sus-camb-${c.actual}`);
    assert.equal((await volver(c.studioId, c.recibo)).data.motivo, 'cobro_en_curso');
  });
});
