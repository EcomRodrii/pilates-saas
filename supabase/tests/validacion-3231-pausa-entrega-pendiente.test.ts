// Validación de #3231 en base AISLADA (job `calidad-rls`, Supabase desechable, datos
// ficticios, sin Stripe ni dinero real). El cargo de Stripe se SIMULA: el recibo llega
// COBRADO con un PaymentIntent inventado, como lo dejaría el webhook, y la entrega queda
// pendiente como si la base hubiera fallado al extender.
//
// Escenario pedido para Marcos:
//   cuota mensual EN PAUSA + recibo de renovación ABONADO + entrega pendiente
//   + dos pasadas del conciliador
// Esperado:
//   un solo cobro (ningún recibo ni intento nuevo), un periodo, créditos una sola vez,
//   la pausa sigue (cuota PAUSADA, pausa ACTIVA, congelación abierta) y el cupo de la
//   tarifa no se mueve. Al reanudar, los días pausados se suman sobre el periodo pagado.
//
// Cada comprobación imprime su línea «EVIDENCIA …» en el log del CI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';
import { repararEntregasPendientes } from '../../lib/billing/entregas-pendientes.ts';

const admin = clienteAdminLocal();

async function ok<T>(paso: string, q: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await q;
  assert.ok(!error, `${paso}: ${error?.message}`);
  return data;
}
const evidencia = (clave: string, esperado: unknown, observado: unknown) =>
  console.log(`EVIDENCIA ${clave}: esperado=${JSON.stringify(esperado)} observado=${JSON.stringify(observado)}`);

test('#3231 · cuota en pausa con renovación abonada y entrega pendiente: dos pasadas, un cobro, un periodo, créditos una vez, pausa y cupo intactos', async () => {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const sid = studio.studioId;
    const socioId = await crearSocia(admin, sid);
    const sufijo = `${process.pid}-${Date.now()}`;
    const planId = `plan-val3231-${sufijo}`;
    const susId = `sus-val3231-${sufijo}`;
    const reciboId = `rec-renov-val3231-${sufijo}`;
    const PI = `pi_test_ficticio_${sufijo}`;
    const FIN = '2027-01-31';

    await ok('estudio: cobro el día 1', admin.from('studios').update({ cobro_dia_1_activo: true, congelacion_permitida: true }).eq('id', sid));
    await ok('tarifa mensual con cupo de 3 altas', admin.from('planes_tarifa').insert({
      id: planId, studio_id: sid, nombre: 'Mensual ficticia validación', precio: 69, tipo: 'MENSUAL',
      periodicidad_meses: 1, activo: true, max_altas_activas: 3,
    }));
    await ok('cuota activa hasta el 31/1', admin.from('suscripciones').insert({
      id: susId, studio_id: sid, socio_id: socioId, plan_id: planId, estado: 'ACTIVA', fecha_inicio: '2026-12-01', fecha_fin: FIN,
    }));
    await ok('regla de créditos de renovación', admin.from('reward_rules').insert({
      id: `regla-val3231-${sufijo}`, studio_id: sid, trigger: 'RENOVACION_PLAN', nombre: 'Renovar', creditos: 5, activa: true,
    }));

    // La pausa, con la RPC real: hoy, sin fecha de vuelta y sin cuota de mantenimiento.
    const hoy = await ok('hoy del estudio', admin.rpc('hoy_estudio'));
    await ok('crear la pausa', admin.rpc('crear_pausa_membresia', {
      p_id: `pausa-val3231-${sufijo}`, p_studio_id: sid, p_socio_id: socioId, p_desde: hoy,
      p_vuelve_el: null, p_cuota: null, p_cobro_automatico: false, p_actor: studio.authUserId,
    }));
    const susPausada = await ok('cuota tras pausar', admin.from('suscripciones').select('estado').eq('id', susId).single());
    assert.equal(susPausada.estado, 'PAUSADA', 'la pausa se activó');

    // El recibo de renovación que ya estaba pendiente al pausar, abonado por UN cargo
    // (simulado) y con la entrega pendiente.
    await ok('recibo abonado con la entrega pendiente', admin.from('recibos').insert({
      id: reciboId, studio_id: sid, socio_id: socioId, suscripcion_id: susId, concepto: 'Renovación ficticia',
      importe: 69, estado: 'COBRADO', es_renovacion: true, fecha_vencimiento: FIN, fecha_cobro: new Date().toISOString(),
      metodo_cobro: 'TARJETA', stripe_payment_intent_id: PI, entrega_pendiente_desde: new Date().toISOString(),
    }));

    const cupoAntes = await ok('cupo antes', admin.rpc('tarifa_disponibilidad', { p_studio_id: sid, p_plan_id: planId }));
    const recibosAntes = await ok('recibos antes', admin.from('recibos').select('id').eq('studio_id', sid));
    const intentosAntes = await ok('intentos antes', admin.from('cobros_intentos').select('payment_intent_id').eq('studio_id', sid));

    // Recepción intenta renovar A MANO mientras la entrega está pendiente: la base lo rechaza (si no,
    // el conciliador extendería después sobre la fecha ya extendida: dos periodos por un cobro).
    const manual = await studio.comoPropietaria.from('suscripciones').update({ fecha_fin: '2027-02-28' }).eq('id', susId);
    evidencia('renovar a mano con la entrega pendiente', 'ENTREGA_RENOVACION_PENDIENTE', manual.error?.message ?? null);
    assert.match(manual.error?.message ?? '', /ENTREGA_RENOVACION_PENDIENTE/);
    const intacta = await ok('cuota tras el intento manual', admin.from('suscripciones').select('fecha_fin').eq('id', susId).single());
    assert.equal(intacta.fecha_fin, FIN);

    // Dos pasadas del conciliador (solo las de este estudio: la base del job es compartida).
    const p1 = await repararEntregasPendientes(admin, {}, { studioId: sid });
    // Una segunda marca tardía sobre el mismo recibo no puede entregar otra vez.
    await ok('marca repetida', admin.from('recibos').update({ entrega_pendiente_desde: new Date().toISOString() }).eq('id', reciboId));
    const p2 = await repararEntregasPendientes(admin, {}, { studioId: sid });
    console.log(`EVIDENCIA pasadas: 1ª=${JSON.stringify(p1)} 2ª=${JSON.stringify(p2)}`);
    assert.equal(p1.entregadas, 1);
    assert.equal(p2.entregadas, 0, 'la segunda pasada no entrega nada');
    assert.equal(p2.yaDecididas, 1);
    assert.deepEqual([p1.fallidas, p2.fallidas], [[], []]);

    const sus = await ok('cuota después', admin.from('suscripciones').select('estado, fecha_fin').eq('id', susId).single());
    const rec = await ok('recibo después', admin.from('recibos')
      .select('estado, entrega_tipo, entrega_aplicada, entrega_fecha_fin_antes, entrega_fecha_fin_despues, entrega_estado_antes, entrega_pendiente_desde')
      .eq('id', reciboId).single());
    const ganancias = await ok('créditos', admin.from('credit_transactions').select('creditos').eq('studio_id', sid).eq('ref_id', reciboId).eq('tipo', 'GANANCIA'));
    const recibosDespues = await ok('recibos después', admin.from('recibos').select('id, stripe_payment_intent_id').eq('studio_id', sid));
    const intentosDespues = await ok('intentos después', admin.from('cobros_intentos').select('payment_intent_id').eq('studio_id', sid));
    const pausa = await ok('pausa', admin.from('pausas_membresia').select('estado').eq('studio_id', sid).single());
    const congelacion = await ok('congelación', admin.from('congelaciones').select('hasta').eq('suscripcion_id', susId).single());
    const cupoDespues = await ok('cupo después', admin.rpc('tarifa_disponibilidad', { p_studio_id: sid, p_plan_id: planId }));

    const cobros = recibosDespues.filter(r => r.stripe_payment_intent_id === PI).length;
    evidencia('un solo cobro (recibos con el PI)', 1, cobros);
    evidencia('recibos del estudio (antes→después)', recibosAntes.length, recibosDespues.length);
    evidencia('intentos de cobro (antes→después)', intentosAntes.length, intentosDespues.length);
    evidencia('fin de periodo (un mes)', '2027-02-28', sus.fecha_fin);
    evidencia('snapshot', { tipo: 'MENSUAL', aplicada: true, antes: FIN, despues: '2027-02-28', estadoAntes: 'PAUSADA' },
      { tipo: rec.entrega_tipo, aplicada: rec.entrega_aplicada, antes: rec.entrega_fecha_fin_antes, despues: rec.entrega_fecha_fin_despues, estadoAntes: rec.entrega_estado_antes });
    evidencia('marca de entrega pendiente', null, rec.entrega_pendiente_desde);
    evidencia('créditos GANANCIA del recibo', [5], ganancias.map(g => g.creditos));
    evidencia('cuota / pausa / congelación', ['PAUSADA', 'ACTIVA', null], [sus.estado, pausa.estado, congelacion.hasta]);
    evidencia('cupo (antes = después)', cupoAntes, cupoDespues);

    assert.equal(cobros, 1);
    assert.equal(recibosDespues.length, recibosAntes.length, 'ningún recibo nuevo');
    assert.equal(intentosDespues.length, intentosAntes.length, 'ningún intento de cobro nuevo');
    assert.equal(sus.fecha_fin, '2027-02-28', 'un periodo, no dos');
    assert.equal(rec.entrega_tipo, 'MENSUAL');
    assert.equal(rec.entrega_aplicada, true);
    assert.equal(rec.entrega_estado_antes, 'PAUSADA');
    assert.equal(rec.entrega_pendiente_desde, null);
    assert.deepEqual(ganancias.map(g => g.creditos), [5], 'créditos una sola vez');
    assert.equal(sus.estado, 'PAUSADA', 'cobrar no deshace la pausa');
    assert.equal(pausa.estado, 'ACTIVA');
    assert.equal(congelacion.hasta, null, 'la congelación sigue abierta');
    assert.deepEqual(cupoDespues, cupoAntes, 'el cupo de la tarifa no se mueve');

    // Sin marca, recepción vuelve a poder editar la fecha (y la deja como estaba).
    const trasReparar = await studio.comoPropietaria.from('suscripciones').update({ fecha_fin: '2027-02-28' }).eq('id', susId);
    assert.ok(!trasReparar.error, `sin entrega pendiente el panel edita: ${trasReparar.error?.message}`);

    // Al reanudar a los 10 días, se suman sobre el periodo YA pagado.
    const vuelta = new Date(`${hoy}T12:00:00Z`);
    vuelta.setUTCDate(vuelta.getUTCDate() + 10);
    const finTrasReanudar = await ok('reanudar', admin.rpc('reanudar_congelacion_interno', {
      p_suscripcion_id: susId, p_studio_id: sid, p_fecha: vuelta.toISOString().slice(0, 10),
    }));
    const susFinal = await ok('cuota reanudada', admin.from('suscripciones').select('estado').eq('id', susId).single());
    evidencia('reanudar: fin y estado', ['2027-03-10', 'ACTIVA'], [finTrasReanudar, susFinal.estado]);
    assert.equal(finTrasReanudar, '2027-03-10', '28/2 + 10 días pausados');
    assert.equal(susFinal.estado, 'ACTIVA');
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
});
