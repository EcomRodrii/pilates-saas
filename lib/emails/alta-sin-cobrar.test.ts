import { test } from 'node:test';
import assert from 'node:assert/strict';
import { correoFalloPagoSaas } from './tentare/cuenta.ts';

const base = { estudioNombre: 'Estudio', plan: 'Pro', urlSuscripcion: 'https://x.test/suscripcion', alta: true };

test('alta fallida: con la suscripción viva pide completar el pago; cancelada, volver a elegir', () => {
  const viva = correoFalloPagoSaas({ ...base, pendiente: true });
  assert.match(viva, /Completar pago/);
  assert.doesNotMatch(viva, /volver a elegirlo/);
  assert.match(correoFalloPagoSaas({ ...base, pendiente: false }), /volver a elegirlo/);
});
