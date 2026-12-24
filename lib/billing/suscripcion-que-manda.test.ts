import { test } from 'node:test';
import assert from 'node:assert/strict';
import { queHacerConUnaMuerte, suscripcionQueManda } from './suscripcion-que-manda.ts';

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

const stripe = (guardada: string | null, otras: { id: string; status: string }[] = []) => ({
  estadoDe: async () => guardada,
  otrasDelMismo: async () => otras,
});

test('cancelar la repetida no toca el estado si la guardada sigue viva', async () => {
  assert.equal(await queHacerConUnaMuerte(stripe('active'), 'sub_a', { id: 'sub_b', status: 'canceled' }), 'ignorar');
});

test('si la repetida había pisado la guardada, al morir manda la que sigue viva', async () => {
  const s = stripe(null, [{ id: 'sub_a', status: 'active' }, { id: 'sub_b', status: 'canceled' }]);
  assert.deepEqual(await queHacerConUnaMuerte(s, 'sub_b', { id: 'sub_b', status: 'canceled' }), { sustituta: 'sub_a' });
});

test('sin ninguna otra viva se aplica, también si la guardada no existe en Stripe', async () => {
  assert.equal(await queHacerConUnaMuerte(stripe(null), 'sub_no_existe', { id: 'sub_b', status: 'canceled' }), 'aplicar');
  assert.equal(await queHacerConUnaMuerte(stripe('canceled', [{ id: 'sub_c', status: 'incomplete' }]), 'sub_a', { id: 'sub_b', status: 'canceled' }), 'aplicar');
});

test('el aviso de una suscripción viva se aplica sin preguntar nada', async () => {
  const s = { estadoDe: async () => assert.fail(), otrasDelMismo: async () => assert.fail() };
  assert.equal(await queHacerConUnaMuerte(s, 'sub_a', { id: 'sub_b', status: 'active' }), 'aplicar');
});
