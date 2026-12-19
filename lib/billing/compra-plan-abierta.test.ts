import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claveDeCompraPlan, decidirCompraPlan, mismaCompra, type ContenidoCompraPlan, type FilaCompraPlan } from './compra-plan-abierta.ts';
import { claveDePagoDeClase } from './pago-de-clase.ts';

// Datos ficticios.
const AHORA = Date.parse('2026-12-19T10:00:00Z');
const contenido: ContenidoCompraPlan = { planId: 'plan-bono-10', codigoDescuentoId: null, importeCentimos: 9000, terminosHash: 'h1' };
const fila = (o: Partial<FilaCompraPlan> = {}): FilaCompraPlan => ({
  id: 'cpa-1', estado: 'ABIERTA', plan_id: 'plan-bono-10', codigo_descuento_id: null, importe_centimos: 9000, terminos_hash: 'h1',
  payment_intent_id: 'pi_test_1', creado_en: '2026-12-19T09:50:00Z', actualizado_en: '2026-12-19T09:58:00Z', ...o,
});

test('sin compra viva (o cerrada) se crea', () => {
  assert.equal(decidirCompraPlan(null, contenido, AHORA), 'crear');
  assert.equal(decidirCompraPlan(fila({ estado: 'CERRADA' }), contenido, AHORA), 'crear');
});

test('fila sin cobro: reciente = otra petición lo crea; vieja = petición muerta, se cierra y se abre otra', () => {
  assert.equal(decidirCompraPlan(fila({ payment_intent_id: null, creado_en: '2026-12-19T09:59:30Z' }), contenido, AHORA), 'preparandose');
  assert.equal(decidirCompraPlan(fila({ payment_intent_id: null, creado_en: '2026-12-19T09:58:00Z' }), contenido, AHORA), 'cerrar-y-crear');
});

test('con cobro hay que mirarlo en Stripe; si no se puede, no se crea otro', () => {
  assert.equal(decidirCompraPlan(fila(), contenido, AHORA), 'mirar-stripe');
  assert.equal(decidirCompraPlan(fila(), contenido, AHORA, { estado: null }), 'no-se-sabe');
  assert.equal(decidirCompraPlan(fila(), contenido, AHORA, { estado: 'algo_nuevo' }), 'no-se-sabe');
});

test('REINTENTO de la misma compra con el cobro pagable: el MISMO cobro, en cualquier minuto', () => {
  assert.equal(decidirCompraPlan(fila(), contenido, AHORA, { estado: 'requires_payment_method' }), 'reutilizar');
  assert.equal(decidirCompraPlan(fila(), contenido, AHORA + 3 * 3600_000, { estado: 'requires_confirmation' }), 'reutilizar');
});

test('otro contenido (código, importe, plan) con cobro pagable: se cancela el anterior antes de abrir otro', () => {
  assert.equal(decidirCompraPlan(fila(), { ...contenido, codigoDescuentoId: 'cod-diez' }, AHORA, { estado: 'requires_payment_method' }), 'cancelar-y-crear');
  assert.equal(decidirCompraPlan(fila(), { ...contenido, importeCentimos: 8100 }, AHORA, { estado: 'requires_payment_method' }), 'cancelar-y-crear');
});

test('cobrado y sin entregar todavía: en curso (el doble cobro que se evita)', () => {
  assert.equal(decidirCompraPlan(fila(), contenido, AHORA, { estado: 'succeeded' }), 'mirar-entrega');
  assert.equal(decidirCompraPlan(fila(), contenido, AHORA, { estado: 'succeeded', entregado: false }), 'en-curso');
  assert.equal(decidirCompraPlan(fila(), contenido, AHORA, { estado: 'succeeded', entregado: null }), 'no-se-sabe');
  assert.equal(decidirCompraPlan(fila(), contenido, AHORA, { estado: 'processing' }), 'en-curso');
  assert.equal(decidirCompraPlan(fila(), contenido, AHORA, { estado: 'requires_capture' }), 'en-curso');
});

test('COMPRA POSTERIOR legítima: la anterior entregada, cancelada o devuelta deja abrir otra', () => {
  assert.equal(decidirCompraPlan(fila(), contenido, AHORA, { estado: 'succeeded', entregado: true }), 'cerrar-y-crear');
  assert.equal(decidirCompraPlan(fila(), contenido, AHORA, { estado: 'canceled' }), 'cerrar-y-crear');
  assert.equal(decidirCompraPlan(fila(), contenido, AHORA, { estado: 'succeeded', reembolsado: true }), 'cerrar-y-crear');
});

test('3DS a medias: reciente bloquea sin cobrar; abandonado (10 min desde la última entrega) se cancela', () => {
  assert.equal(decidirCompraPlan(fila({ actualizado_en: '2026-12-19T09:55:00Z' }), contenido, AHORA, { estado: 'requires_action' }), 'a-medias');
  assert.equal(decidirCompraPlan(fila({ actualizado_en: '2026-12-19T09:49:00Z' }), contenido, AHORA, { estado: 'requires_action' }), 'cancelar-y-crear');
});

test('mismaCompra compara plan, código, importe y condiciones', () => {
  assert.equal(mismaCompra(fila(), contenido), true);
  assert.equal(mismaCompra(fila(), { ...contenido, planId: 'otro' }), false);
  // El estudio cambió sus condiciones: el cobro viejo lleva el sello viejo, no se reutiliza.
  assert.equal(mismaCompra(fila(), { ...contenido, terminosHash: 'h2' }), false);
  assert.equal(decidirCompraPlan(fila(), { ...contenido, terminosHash: 'h2' }, AHORA, { estado: 'requires_payment_method' }), 'cancelar-y-crear');
});

test('la clave es la fila, con prefijo propio (no choca con la de pagos de clase)', () => {
  assert.equal(claveDeCompraPlan('cpa-1'), 'checkout-embebido-plan-v1-cpa-1');
  assert.notEqual(claveDeCompraPlan('x'), claveDePagoDeClase('x'));
});
