import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suscripcionesQueDaDeBajaElAlta } from './alta-bajas.ts';

const planes = [
  { id: 'cuota', tipo: 'MENSUAL' }, { id: 'cuota2', tipo: 'MENSUAL' }, { id: 'bono', tipo: 'BONO' }, { id: 'suelta', tipo: 'PUNTUAL' },
];
const subs = [
  { id: 'manual', socioId: 's', planId: 'cuota', estado: 'ACTIVA' },
  { id: 'stripe', socioId: 's', planId: 'cuota', estado: 'ACTIVA', stripeSubscriptionId: 'sub_ficticia' },
  { id: 'gastado', socioId: 's', planId: 'bono', estado: 'ACTIVA', sesionesRestantes: 0 },
  { id: 'con-saldo', socioId: 's', planId: 'bono', estado: 'ACTIVA', sesionesRestantes: 4 },
  { id: 'clase', socioId: 's', planId: 'suelta', estado: 'ACTIVA' },
  { id: 'pausada', socioId: 's', planId: 'cuota', estado: 'PAUSADA' },
  { id: 'otra', socioId: 'x', planId: 'cuota', estado: 'ACTIVA' },
];
const baja = (tipoPlanNuevo: string) =>
  suscripcionesQueDaDeBajaElAlta({ socioId: 's', tipoPlanNuevo, suscripciones: subs, planes }).map(s => s.id).sort();

test('alta de un bono o una clase suelta: la cuota mensual (manual o Stripe) convive; solo cae lo gastado', () => {
  assert.deepEqual(baja('BONO'), ['gastado']);
  assert.deepEqual(baja('PUNTUAL'), ['gastado']);
});

test('alta de otra cuota mensual: sustituye a la cuota activa (explícito), también la de Stripe (la base exige cancelarla antes en Stripe)', () => {
  assert.deepEqual(baja('MENSUAL'), ['gastado', 'manual', 'stripe']);
});

test('paridad con la base: sesiones sin informar, plan borrado o sin tipo y Stripe en un plan que no es cuota', () => {
  const casos = [
    { id: 'bono-null', socioId: 's', planId: 'bono', estado: 'ACTIVA', sesionesRestantes: null },
    { id: 'sin-plan', socioId: 's', planId: 'borrado', estado: 'ACTIVA' },
    { id: 'stripe-bono', socioId: 's', planId: 'bono', estado: 'ACTIVA', sesionesRestantes: 0, stripeSubscriptionId: 'sub_ficticia' },
  ];
  const b = (tipo: string) => suscripcionesQueDaDeBajaElAlta({ socioId: 's', tipoPlanNuevo: tipo, suscripciones: casos, planes }).map(s => s.id).sort();
  // Como `v_esperadas`: sin saldo y sin plan se dan de baja; lo de Stripe solo lo sustituye
  // una cuota nueva (y la base entonces pide cancelarlo antes en Stripe).
  assert.deepEqual(b('BONO'), ['bono-null', 'sin-plan']);
  assert.deepEqual(b('MENSUAL'), ['bono-null', 'sin-plan', 'stripe-bono']);
});
