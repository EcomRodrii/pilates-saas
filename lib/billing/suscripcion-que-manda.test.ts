import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esBajaDeUnaDuplicada, suscripcionQueManda } from './suscripcion-que-manda.ts';

const sede = { subscriptionId: 'sub_sede', customerId: 'cus_sede' };
const cadena = { subscriptionId: 'sub_cad', customerId: 'cus_cad' };

test('la cadena viva manda; cancelada, la sede vuelve a la suya', () => {
  assert.deepEqual(suscripcionQueManda(sede, { ...cadena, estado: 'active' }), { ...cadena, esCadena: true });
  assert.deepEqual(suscripcionQueManda(sede, { ...cadena, estado: 'canceled' }), { ...sede, esCadena: false });
  assert.deepEqual(suscripcionQueManda(sede, null), { ...sede, esCadena: false });
});

test('sede sin suscripción propia: se sigue viendo la de la cadena aunque esté cancelada', () => {
  const sinNada = { subscriptionId: null, customerId: null };
  assert.deepEqual(suscripcionQueManda(sinNada, { ...cadena, estado: 'canceled' }), { ...cadena, esCadena: true });
});

test('solo se ignora la muerte de OTRA suscripción con la del estudio viva', async () => {
  const viva = async () => 'active';
  const muerta = async () => 'canceled';
  assert.equal(await esBajaDeUnaDuplicada(viva, 'sub_a', { id: 'sub_b', status: 'canceled' }), true);
  assert.equal(await esBajaDeUnaDuplicada(muerta, 'sub_a', { id: 'sub_b', status: 'canceled' }), false);
  assert.equal(await esBajaDeUnaDuplicada(viva, 'sub_a', { id: 'sub_a', status: 'canceled' }), false);
  assert.equal(await esBajaDeUnaDuplicada(viva, 'sub_a', { id: 'sub_b', status: 'active' }), false);
  assert.equal(await esBajaDeUnaDuplicada(viva, null, { id: 'sub_b', status: 'canceled' }), false);
});
