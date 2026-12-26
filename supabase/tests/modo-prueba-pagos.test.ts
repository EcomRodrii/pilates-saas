// El interruptor del modo de prueba y la marca de sus cobros solo los escribe el servidor (migr 20261226180000).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type Stripe from 'stripe';
import { bloqueoPorModoPrueba } from '../../lib/payments/modo-prueba.ts';
import { crearPagoPrueba } from '../../lib/payments/pago-prueba.ts';
import { anotarEventoPrueba } from '../../lib/payments/modo-prueba-webhook.ts';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();

test('la propietaria no puede cambiar el modo ni fabricar cobros de prueba desde el navegador', async () => {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const navegador = studio.comoPropietaria;

    const cambio = await navegador.from('studios').update({ pagos_modo_prueba: true }).eq('id', studio.studioId);
    assert.ok(cambio.error, 'el navegador no escribe el interruptor');

    const socioId = await crearSocia(admin, studio.studioId);
    const recibo = (id: string, esPrueba: boolean) => ({
      id, studio_id: studio.studioId, socio_id: socioId, concepto: 'Prueba', importe: 10, estado: 'PENDIENTE',
      fecha_vencimiento: new Date().toISOString().slice(0, 10), es_prueba: esPrueba,
    });
    const falso = await navegador.from('recibos').insert(recibo(`rec-mp-a-${Date.now()}`, true));
    assert.ok(falso.error, 'el navegador no crea cobros de prueba');

    const id = `rec-mp-b-${Date.now()}`;
    const real = await admin.from('recibos').insert(recibo(id, false));
    assert.ok(!real.error, real.error?.message);
    const convertido = await admin.from('recibos').update({ es_prueba: true }).eq('id', id);
    assert.ok(convertido.error, 'un cobro real no se convierte en prueba, ni desde el servidor');
  } finally {
    await admin.from('recibos').delete().eq('studio_id', studio.studioId);
    await limpiarFixtures(admin, [studio]);
  }
});

test('pedidos y avisos de prueba: cerrados al navegador, y un aviso no entra dos veces por cuenta', async () => {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const pedido = { id: `psbx_${Date.now()}abc`, studio_id: studio.studioId, importe_centimos: 6900 };
    const alta = await admin.from('pagos_prueba_pedidos').insert(pedido);
    assert.ok(!alta.error, alta.error?.message);
    const leido = await studio.comoPropietaria.from('pagos_prueba_pedidos').select('id');
    assert.ok(leido.error || leido.data.length === 0);
    assert.ok((await studio.comoPropietaria.from('pagos_prueba_pedidos').insert({ ...pedido, id: `${pedido.id}x` })).error);

    const aviso = { cuenta: 'plataforma', evento_id: `evt_${pedido.id}`, studio_id: studio.studioId, pedido_id: pedido.id, tipo: 'payment_intent.succeeded' };
    assert.ok(!(await admin.from('pagos_prueba_eventos').insert(aviso)).error);
    assert.equal((await admin.from('pagos_prueba_eventos').insert(aviso)).error?.code, '23505');
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
});

test('activar y salir del modo solo afecta a ese estudio', async () => {
  const a = await crearStudioConPropietaria(admin);
  const b = await crearStudioConPropietaria(admin);
  const poner = (activo: boolean) => admin.from('studios').update({ pagos_modo_prueba: activo }).eq('id', a.studioId);
  try {
    assert.equal(await bloqueoPorModoPrueba(admin, a.studioId, () => true), null);
    assert.ok(!(await poner(true)).error);
    assert.ok(await bloqueoPorModoPrueba(admin, a.studioId, () => true));
    assert.equal(await bloqueoPorModoPrueba(admin, b.studioId, () => true), null);
    const ajena = await b.comoPropietaria.from('studios').update({ pagos_modo_prueba: false }).eq('id', a.studioId).select('id');
    assert.ok(ajena.error || ajena.data.length === 0, 'otra propietaria no lo apaga');
    assert.ok(!(await poner(false)).error);
    assert.equal(await bloqueoPorModoPrueba(admin, a.studioId, () => true), null);
  } finally {
    await limpiarFixtures(admin, [a, b]);
  }
});

test('del pago de prueba al aviso: tarifa propia, un solo pedido y nada en recibos', async () => {
  const a = await crearStudioConPropietaria(admin);
  const b = await crearStudioConPropietaria(admin);
  const planId = `plan-mp-${Date.now()}`;
  try {
    const plan = await admin.from('planes_tarifa').insert({ id: planId, studio_id: a.studioId, nombre: 'Tarifa de prueba', precio: 69, tipo: 'BONO', sesiones: 4 });
    assert.ok(!plan.error, plan.error?.message);
    let metadata: Record<string, string> = {};
    const stripe = { checkout: { sessions: { create: async (p: { payment_intent_data: { metadata: Record<string, string> } }) => {
      metadata = p.payment_intent_data.metadata;
      return { url: 'https://checkout.stripe.test/x', livemode: false };
    } } } } as unknown as Stripe;

    assert.equal((await crearPagoPrueba(admin, stripe, { studioId: b.studioId, planId, base: 'https://x' })).ok, false);
    assert.ok((await crearPagoPrueba(admin, stripe, { studioId: a.studioId, planId, base: 'https://x' })).ok);

    const evento = (studioId: string) => ({
      id: `evt_${metadata.tentarePedidoPrueba}`, livemode: false, type: 'payment_intent.succeeded',
      data: { object: { amount: 6900, currency: 'eur', metadata: { ...metadata, tentareStudioId: studioId } } },
    }) as unknown as Stripe.Event;
    assert.equal((await anotarEventoPrueba(admin, evento(b.studioId))).status, 422);
    assert.equal((await anotarEventoPrueba(admin, evento(a.studioId))).status, 200);
    assert.equal((await anotarEventoPrueba(admin, evento(a.studioId))).body.repetido, true);

    const pedidos = await admin.from('pagos_prueba_pedidos').select('estado').eq('studio_id', a.studioId);
    assert.deepEqual(pedidos.data, [{ estado: 'PAGADO' }]);
    for (const tabla of ['recibos', 'reservas'] as const) {
      const { count, error } = await admin.from(tabla).select('id', { count: 'exact', head: true }).eq('studio_id', a.studioId);
      assert.ok(!error, error?.message);
      assert.equal(count, 0, tabla);
    }
  } finally {
    await admin.from('planes_tarifa').delete().eq('id', planId);
    await limpiarFixtures(admin, [a, b]);
  }
});
