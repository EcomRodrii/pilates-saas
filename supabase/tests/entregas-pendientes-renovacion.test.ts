// Un recibo de renovación YA COBRADO cuya entrega quedó pendiente lo recoge el
// conciliador sin duplicar el periodo ni los créditos. Contra Postgres de verdad
// (job `calidad-rls`), con la entrega real (`aplicarRenovacionServidor`) y la RPC
// real (`extender_cuota_por_recibo`, migr 20261221150000). Datos ficticios.
//
// Casos:
//  · repetir la reparación (dos pasadas del conciliador) entrega UNA vez;
//  · dos reparaciones a la vez entregan UNA vez;
//  · «respuesta perdida»: la extensión entró pero el servidor no lo supo y marcó
//    pendiente; la reparación ve que el recibo ya decidió y no suma otro mes;
//  · los créditos de la renovación se otorgan una sola vez por recibo.
//
// Ver `supabase/tests/rls-invariantes.test.ts` para por qué vive en `supabase/tests/`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';
import { repararEntregasPendientes } from '../../lib/billing/entregas-pendientes.ts';

const admin = clienteAdminLocal();
const FIN = '2027-01-31';
const FIN_UN_MES_DESPUES = '2027-02-28';

async function ok<T>(paso: string, q: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await q;
  assert.ok(!error, `${paso}: ${error?.message}`);
  return data;
}

/** Un estudio con una socia, su cuota mensual que vence el 31/1 y un recibo de renovación COBRADO sin entregar. */
async function escenario(etiqueta: string, tipo: 'MENSUAL' | 'BONO' = 'MENSUAL') {
  const studio = await crearStudioConPropietaria(admin);
  const socioId = await crearSocia(admin, studio.studioId);
  const sufijo = `${etiqueta}-${process.pid}-${Date.now()}`;
  const planId = `plan-${sufijo}`;
  const susId = `sus-${sufijo}`;
  const reciboId = `rec-renov-${sufijo}`;
  estudioEnCurso = studio.studioId;
  // Cobro el día 1: del 31/1 la renovación lleva al 28/2, sin depender del aniversario.
  await ok('cobro el día 1', admin.from('studios').update({ cobro_dia_1_activo: true }).eq('id', studio.studioId));
  await ok('tarifa', admin.from('planes_tarifa').insert({
    id: planId, studio_id: studio.studioId, nombre: 'Tarifa ficticia', precio: 69, tipo, activo: true,
    ...(tipo === 'BONO' ? { sesiones: 10 } : { periodicidad_meses: 1 }),
  }));
  await ok('cuota', admin.from('suscripciones').insert({
    id: susId, studio_id: studio.studioId, socio_id: socioId, plan_id: planId, estado: 'ACTIVA',
    fecha_inicio: '2026-12-01', fecha_fin: FIN, ...(tipo === 'BONO' ? { sesiones_restantes: 0 } : {}),
  }));
  await ok('regla de créditos', admin.from('reward_rules').insert({
    id: `regla-${sufijo}`, studio_id: studio.studioId, trigger: 'RENOVACION_PLAN', nombre: 'Renovar', creditos: 5, activa: true,
  }));
  await ok('recibo cobrado con la entrega pendiente', admin.from('recibos').insert({
    id: reciboId, studio_id: studio.studioId, socio_id: socioId, suscripcion_id: susId,
    concepto: 'Renovación ficticia', importe: 69, estado: 'COBRADO', es_renovacion: true,
    fecha_vencimiento: FIN, fecha_cobro: new Date().toISOString(),
    entrega_pendiente_desde: new Date(Date.now() - 60_000).toISOString(),
  }));
  return { studio, socioId, susId, reciboId };
}

async function foto(e: { studio: StudioFixture; susId: string; reciboId: string; socioId: string }) {
  const sus = await ok('leer cuota', admin.from('suscripciones').select('fecha_fin, estado').eq('id', e.susId).single());
  const rec = await ok('leer recibo', admin.from('recibos')
    .select('entrega_tipo, entrega_aplicada, entrega_fecha_fin_antes, entrega_fecha_fin_despues, entrega_pendiente_desde')
    .eq('id', e.reciboId).single());
  const ganancias = await ok('leer créditos', admin.from('credit_transactions')
    .select('id, creditos').eq('studio_id', e.studio.studioId).eq('ref_id', e.reciboId).eq('tipo', 'GANANCIA'));
  return { sus, rec, ganancias: (ganancias ?? []) as Array<{ creditos: number }> };
}

/** Una pasada del conciliador sobre las entregas pendientes. */
// Solo las de ESTE estudio: la base del job la comparten otros ficheros.
let estudioEnCurso = '';
const pasada = () => repararEntregasPendientes(admin, {}, { studioId: estudioEnCurso });

test('dos pasadas del conciliador: el periodo se extiende UNA vez y los créditos se dan UNA vez', async () => {
  const e = await escenario('dos-pasadas');
  try {
    const primera = await pasada();
    assert.ok(primera.entregadas >= 1, JSON.stringify(primera));
    // Una marca repetida sobre el mismo recibo (otro error tardío) no entrega otra vez.
    await ok('marca repetida', admin.from('recibos').update({ entrega_pendiente_desde: new Date().toISOString() }).eq('id', e.reciboId));
    await pasada();
    const f = await foto(e);
    assert.equal(f.sus.fecha_fin, FIN_UN_MES_DESPUES, 'un mes, no dos');
    assert.equal(f.rec.entrega_tipo, 'MENSUAL');
    assert.equal(f.rec.entrega_aplicada, true);
    assert.equal(f.rec.entrega_fecha_fin_antes, FIN);
    assert.equal(f.rec.entrega_fecha_fin_despues, FIN_UN_MES_DESPUES);
    assert.equal(f.rec.entrega_pendiente_desde, null, 'la marca se limpia al decidir');
    assert.equal(f.ganancias.length, 1, 'una sola GANANCIA por recibo');
    assert.equal(f.ganancias[0].creditos, 5);
  } finally {
    await limpiarFixtures(admin, [e.studio]);
  }
});

test('dos reparaciones A LA VEZ: una sola extensión', async () => {
  const e = await escenario('a-la-vez');
  try {
    await Promise.all([pasada(), pasada()]);
    const f = await foto(e);
    assert.equal(f.sus.fecha_fin, FIN_UN_MES_DESPUES);
    assert.equal(f.rec.entrega_aplicada, true);
    assert.equal(f.ganancias.length, 1);
  } finally {
    await limpiarFixtures(admin, [e.studio]);
  }
});

test('respuesta perdida: la extensión entró, el servidor marcó pendiente, y la reparación no suma otro mes', async () => {
  const e = await escenario('respuesta-perdida');
  try {
    // La extensión llegó a la base (y limpió la marca en su transacción)…
    const res = await ok('extensión que entró', admin.rpc('extender_cuota_por_recibo', {
      p_recibo_id: e.reciboId, p_studio_id: e.studio.studioId,
      p_estado_leido: 'ACTIVA', p_fin_leido: FIN, p_fin_nuevo: FIN_UN_MES_DESPUES,
    }));
    assert.equal((res as { resultado: string }).resultado, 'APLICADA');
    // …pero la respuesta no llegó y el servidor dejó el recibo pendiente.
    await ok('marca tras el error', admin.from('recibos')
      .update({ entrega_pendiente_desde: new Date().toISOString() }).eq('id', e.reciboId));

    await pasada();
    const f = await foto(e);
    assert.equal(f.sus.fecha_fin, FIN_UN_MES_DESPUES, 'sigue siendo un mes: el recibo ya había decidido');
    assert.equal(f.rec.entrega_pendiente_desde, null);
    assert.equal(f.ganancias.length, 1, 'los créditos de este recibo, una vez');
  } finally {
    await limpiarFixtures(admin, [e.studio]);
  }
});

test('la RPC no deja escribir sobre una cuota que cambió desde que se leyó', async () => {
  const e = await escenario('cambio');
  try {
    await ok('la pausa empieza', admin.from('suscripciones').update({ estado: 'PAUSADA' }).eq('id', e.susId));
    const res = await ok('extender con lo leído antes', admin.rpc('extender_cuota_por_recibo', {
      p_recibo_id: e.reciboId, p_studio_id: e.studio.studioId,
      p_estado_leido: 'ACTIVA', p_fin_leido: FIN, p_fin_nuevo: FIN_UN_MES_DESPUES,
    }));
    assert.equal((res as { resultado: string }).resultado, 'CAMBIO');
    // La reparación relee y entrega sobre lo nuevo: extiende, y la pausa sigue.
    await pasada();
    const f = await foto(e);
    assert.equal(f.sus.fecha_fin, FIN_UN_MES_DESPUES);
    assert.equal(f.sus.estado, 'PAUSADA', 'cobrar no deshace la pausa');
  } finally {
    await limpiarFixtures(admin, [e.studio]);
  }
});

test('BONO con la respuesta perdida: la recarga entró, el recibo quedó pendiente, y la reparación no recarga otra vez', async () => {
  const e = await escenario('bono-respuesta-perdida', 'BONO');
  try {
    const saldo = await ok('recarga que entró', admin.rpc('renovar_bono_idempotente', {
      p_recibo_id: e.reciboId, p_studio_id: e.studio.studioId, p_sesiones: 10,
    }));
    assert.equal(saldo, 10);
    await pasada();
    const sus = await ok('leer bono', admin.from('suscripciones').select('sesiones_restantes').eq('id', e.susId).single());
    assert.equal(sus.sesiones_restantes, 10, '10 sesiones, no 20');
    const rec = await ok('leer recibo', admin.from('recibos').select('entrega_pendiente_desde').eq('id', e.reciboId).single());
    assert.equal(rec.entrega_pendiente_desde, null);
  } finally {
    await limpiarFixtures(admin, [e.studio]);
  }
});

// Regresión (22-dic-2026, reproducido en Stripe Sandbox): cobrar la renovación de un bono en pausa lo
// ponía en ACTIVA. La regla vive en la RPC (migr 20261222210000), así que se prueba contra Postgres.
test('BONO en pausa: cobrarlo suma las sesiones una vez y sigue EN PAUSA', async () => {
  const e = await escenario('bono-en-pausa', 'BONO');
  try {
    await ok('pausa con 2 sesiones', admin.from('suscripciones').update({ estado: 'PAUSADA', sesiones_restantes: 2 }).eq('id', e.susId));
    await pasada();
    await ok('marca repetida', admin.from('recibos').update({ entrega_pendiente_desde: new Date().toISOString() }).eq('id', e.reciboId));
    await pasada();
    const sus = await ok('leer bono', admin.from('suscripciones').select('estado, sesiones_restantes').eq('id', e.susId).single());
    assert.deepEqual(sus, { estado: 'PAUSADA', sesiones_restantes: 12 }, '2 + 10, una vez, y sin deshacer la pausa');
  } finally {
    await limpiarFixtures(admin, [e.studio]);
  }
});

test('BONO caducado: cobrarlo sí lo reactiva, como antes', async () => {
  const e = await escenario('bono-caducado', 'BONO');
  try {
    await ok('caducado', admin.from('suscripciones').update({ estado: 'EXPIRADA' }).eq('id', e.susId));
    await pasada();
    const sus = await ok('leer bono', admin.from('suscripciones').select('estado, sesiones_restantes').eq('id', e.susId).single());
    assert.deepEqual(sus, { estado: 'ACTIVA', sesiones_restantes: 10 });
  } finally {
    await limpiarFixtures(admin, [e.studio]);
  }
});

test('devuelto entre la lectura y la extensión: la RPC no extiende y el conciliador cierra sin entregar', async () => {
  const e = await escenario('devuelto');
  try {
    await ok('devolución', admin.from('recibos').update({ estado: 'DEVUELTO', fecha_devolucion: new Date().toISOString() }).eq('id', e.reciboId));
    const res = await ok('extender un recibo devuelto', admin.rpc('extender_cuota_por_recibo', {
      p_recibo_id: e.reciboId, p_studio_id: e.studio.studioId,
      p_estado_leido: 'ACTIVA', p_fin_leido: FIN, p_fin_nuevo: FIN_UN_MES_DESPUES,
    }));
    assert.equal((res as { resultado: string }).resultado, 'NO_COBRADO');
    await pasada();
    const f = await foto(e);
    assert.equal(f.sus.fecha_fin, FIN, 'sin periodo por un dinero devuelto');
    assert.equal(f.rec.entrega_pendiente_desde, null);
  } finally {
    await limpiarFixtures(admin, [e.studio]);
  }
});
