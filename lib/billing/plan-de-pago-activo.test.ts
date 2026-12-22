import test from 'node:test';
import assert from 'node:assert/strict';
import { planDePagoActivo } from './plan-de-pago-activo.ts';

test('solo un plan de pago confirmado y activo lo es', () => {
  assert.equal(planDePagoActivo('active'), true);
});

test('prueba, pago pendiente o fallido, gratis, cerrado y desconocido no lo son', () => {
  for (const s of ['trialing', 'past_due', 'incomplete', 'unpaid', 'canceled', 'gratis', 'gratis_cerrado', '', null, undefined]) {
    assert.equal(planDePagoActivo(s), false, String(s));
  }
});
