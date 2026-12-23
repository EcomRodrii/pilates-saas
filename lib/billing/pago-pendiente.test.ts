import test from 'node:test';
import assert from 'node:assert/strict';
import { pendienteTerminado, primerPagoSinConfirmar } from './pago-pendiente.ts';

const sub = (status: string, factura: unknown) => ({ status, latest_invoice: factura }) as never;

test('solo la PRIMERA factura sin cobrar deja la suscripción sin activar', () => {
  assert.equal(primerPagoSinConfirmar(sub('incomplete', { billing_reason: 'subscription_create', status: 'open' })), true);
  // Un adeudo en curso figura `active` con la factura abierta.
  assert.equal(primerPagoSinConfirmar(sub('active', { billing_reason: 'subscription_create', status: 'open' })), true);
  assert.equal(primerPagoSinConfirmar(sub('active', { billing_reason: 'subscription_create', status: 'paid' })), false);
  assert.equal(primerPagoSinConfirmar(sub('past_due', { billing_reason: 'subscription_cycle', status: 'open' })), false);
  assert.equal(primerPagoSinConfirmar(sub('incomplete', 'in_1')), true);
  assert.equal(pendienteTerminado('incomplete_expired'), true);
  assert.equal(pendienteTerminado('incomplete'), false);
});

test('una factura anulada con la suscripción viva no retiene el plan; cancelada o caducada no activa nada', () => {
  const anulada = { billing_reason: 'subscription_create', status: 'void' };
  assert.equal(primerPagoSinConfirmar(sub('active', anulada)), false);
  assert.equal(primerPagoSinConfirmar(sub('canceled', anulada)), true);
  assert.equal(primerPagoSinConfirmar(sub('incomplete_expired', anulada)), true);
});
