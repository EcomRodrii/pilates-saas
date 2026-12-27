import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autorizacionValida, decidirAltaDeMenor, tramoDeEdad, UMBRAL_CONSENTIMIENTO_PROPIO, EDAD_MAYORIA } from './autorizacion-tutor.ts';

const HOY = '2026-12-18';
test('tramos: 14 y 18 son los umbrales (por validar) y se comparten con el consentimiento de salud', () => {
  assert.deepEqual([UMBRAL_CONSENTIMIENTO_PROPIO, EDAD_MAYORIA], [14, 18]);
  assert.equal(tramoDeEdad('2013-01-01', HOY), 'MENOR_DE_14');
  assert.equal(tramoDeEdad('2012-12-18', HOY), 'DE_14_A_17', 'cumple 14 hoy');
  assert.equal(tramoDeEdad('2012-12-19', HOY), 'MENOR_DE_14', 'cumple 14 mañana');
  assert.equal(tramoDeEdad('2008-12-18', HOY), 'MAYOR_DE_EDAD', 'cumple 18 hoy');
  assert.equal(tramoDeEdad('2008-12-19', HOY), 'DE_14_A_17');
  assert.equal(tramoDeEdad(null, HOY), 'SIN_FECHA');
  assert.equal(tramoDeEdad('no-es-fecha', HOY), 'SIN_FECHA');
});
test('autorización: nombre de 3 a 120 caracteres y vínculo de la lista cerrada', () => {
  assert.deepEqual(autorizacionValida({ nombre: '  Madre   Ficticia ', vinculo: 'MADRE' }), { nombre: 'Madre Ficticia', vinculo: 'MADRE' });
  for (const mal of [null, {}, { nombre: 'Ab', vinculo: 'MADRE' }, { nombre: 'Madre Ficticia', vinculo: 'VECINA' }, { nombre: 'x'.repeat(121), vinculo: 'PADRE' }, { nombre: 5, vinculo: 'PADRE' }]) {
    assert.equal(autorizacionValida(mal), null, JSON.stringify(mal));
  }
});
test('decisión: con el control apagado nada cambia; sin fecha no se afirma nada; mayor de edad no pide nada', () => {
  assert.deepEqual(decidirAltaDeMenor({ exigirAutorizacionTutor: false }, '2015-01-01', null, HOY), { ok: true, guardar: null });
  assert.deepEqual(decidirAltaDeMenor({ exigirAutorizacionTutor: true }, null, null, HOY), { ok: true, guardar: null });
  assert.deepEqual(decidirAltaDeMenor({ exigirAutorizacionTutor: true }, '1990-01-01', null, HOY), { ok: true, guardar: null });
});
test('decisión: menor sin autorización válida → requerida; con ella → se guarda con su tramo', () => {
  const p = { exigirAutorizacionTutor: true };
  assert.deepEqual(decidirAltaDeMenor(p, '2015-01-01', null, HOY), { ok: false, codigo: 'AUTORIZACION_TUTOR_REQUERIDA' });
  const d = decidirAltaDeMenor(p, '2015-01-01', { nombre: 'Madre Ficticia', vinculo: 'MADRE' }, HOY);
  assert.ok(d.ok && d.guardar?.tramo === 'MENOR_DE_14' && d.guardar.vinculo === 'MADRE');
});

import { readFileSync } from 'node:fs';
for (const ruta of ['app/api/public/checkout-embebido/route.ts', 'app/api/stripe/checkout/route.ts']) test(`${ruta}: la comprobación del menor va ANTES de cualquier llamada a Stripe y el pago online no da de alta a menores`, () => {
  const f = readFileSync(new URL(`../../${ruta}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, '$1');
  const i = f.indexOf('decidirAltaDeMenor(politicaAlta');
  assert.ok(i > 0, 'el checkout aplica la regla');
  const stripe = f.search(/stripe\.(paymentIntents|checkout\.sessions|customers|subscriptions)\.(create|update|cancel)\(/);
  assert.ok(stripe > i, 'ninguna escritura en Stripe antes de la regla');
  assert.match(f, /AUTORIZACION_TUTOR_REQUERIDA/);
});
