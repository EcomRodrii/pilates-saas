import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gestionDelCobro, type CadenaParaElCobro } from './gestion-del-cobro.ts';
import { accionesDisponibles } from './mi-suscripcion/reglas.ts';

const SIN_SUB = { subscriptionId: null, customerId: 'cus_sede' };
const CADENA: CadenaParaElCobro = { subscriptionId: 'sub_c', customerId: 'cus_c', estado: 'active', titular: 'ana' };
const ver = (userId: string, cadena: CadenaParaElCobro | null, sede: { subscriptionId: string | null; customerId: string | null } = SIN_SUB, estado = 'active') =>
  gestionDelCobro({ estado, userId, sede, cadena });

test('activo sin ninguna suscripción es un plan concedido, aunque quede un cliente de Stripe', () => {
  assert.equal(ver('ana', null), 'concedido');
  assert.equal(ver('ana', { ...CADENA, subscriptionId: null, customerId: null }), 'concedido');
});

test('quien paga gestiona lo suyo: estudio suelto, titular de cadena y sede cubierta por su cadena', () => {
  assert.equal(ver('ana', null, { subscriptionId: 'sub_s', customerId: 'cus_s' }), 'propia');
  assert.equal(ver('ana', CADENA), 'propia');
});

test('la suscripción de una cadena ajena no se gestiona desde otra sede', () => {
  assert.equal(ver('eva', CADENA), 'de-otra');
  assert.equal(ver('eva', { ...CADENA, estado: 'unpaid' }, SIN_SUB, 'unpaid'), 'de-otra');
  // Cliente compartido entre la sede y la cadena: el portal también lo negaría.
  assert.equal(ver('eva', { ...CADENA, estado: 'canceled', subscriptionId: null }, { subscriptionId: null, customerId: 'cus_c' }), 'de-otra');
});

test('una sede que paga su plan propio, con la cadena sin pagar, lo sigue gestionando', () => {
  assert.equal(ver('eva', { ...CADENA, estado: 'canceled' }, { subscriptionId: 'sub_s', customerId: 'cus_s' }), 'propia');
});

test('sin estado activo no se llama concedido a nada', () => {
  for (const estado of ['gratis', 'trialing', 'canceled', 'unpaid']) assert.equal(ver('ana', null, SIN_SUB, estado), 'propia');
});

test('quien contrató la cadena puede dar de baja; otra sede, no', () => {
  const base = { estado: 'active', plan: 'CADENA' as const, intervalo: 'mensual' as const, bajaProgramada: false, esCadena: true, tieneComplementos: false, anualDisponible: true };
  assert.equal(accionesDisponibles({ ...base, titularCadena: true }).cancelar, true);
  assert.equal(accionesDisponibles({ ...base, titularCadena: false }).cancelar, false);
});

test('el GET de «Mi suscripción» no pide ni devuelve tarjeta ni facturas de una cadena ajena', () => {
  const ruta = readFileSync(new URL('../../app/api/billing/mi-suscripcion/route.ts', import.meta.url), 'utf8');
  assert.match(ruta, /cadenaDeOtro \? \{ data: \[\] as Stripe\.Invoice\[\] \} : stripe\.invoices\.list/);
  assert.match(ruta, /const pm = cadenaDeOtro \? null/);
  assert.match(ruta, /actualizarTarjeta: acciones\.actualizarTarjeta && !cadenaDeOtro/);
});
