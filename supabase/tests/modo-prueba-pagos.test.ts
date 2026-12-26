// El interruptor del modo de prueba y la marca de sus cobros solo los escribe el servidor (migr 20261226180000).
import { test } from 'node:test';
import assert from 'node:assert/strict';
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
