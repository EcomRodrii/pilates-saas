import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clasificar } from './agent-context.mjs';

test('amigas y comunidad no se clasifican como reservas', () => {
  const result = clasificar({
    prompt: 'Mejorar las amigas y la comunidad de la app alumna',
  });

  assert.ok(result.domains.includes('producto'));
  assert.ok(!result.domains.includes('reservas'));
});

test('reservas de alumnas siguen siendo reservas', () => {
  const result = clasificar({
    prompt: 'Corregir las reservas de clases de las alumnas',
  });

  assert.ok(result.domains.includes('reservas'));
});

test('pagos y reservas mantienen clasificación multidominio', () => {
  const result = clasificar({
    prompt: 'Corregir la devolución de una reserva pagada con Stripe',
  });

  assert.ok(result.domains.includes('reservas'));
  assert.ok(result.domains.includes('pagos'));
});

test('las rutas sociales reales activan producto', () => {
  for (const path of [
    'lib/student/amigas.ts',
    'lib/comunidad/comentarios-reglas.ts',
    'lib/social/amigas-servidor.ts',
    'lib/network/ranking.ts',
    'app/portal/[slug]/comunidad/page.tsx',
  ]) {
    const result = clasificar({ paths: [path] });
    assert.ok(result.domains.includes('producto'), path);
  }
});

test('las rutas de reservas y pagos conservan su dominio', () => {
  assert.ok(clasificar({
    paths: ['lib/reservas/reserva-mostrador.ts'],
  }).domains.includes('reservas'));

  assert.ok(clasificar({
    paths: ['lib/billing/stripe-cobros.ts'],
  }).domains.includes('pagos'));
});
