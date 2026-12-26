import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asignableEnPanel } from './asignable.ts';

test('asignable desde el panel: a la venta o de venta interna; desactivada o archivada, no', () => {
  assert.equal(asignableEnPanel({ activo: true }), true);
  assert.equal(asignableEnPanel({ activo: false, ventaInterna: true }), true);
  assert.equal(asignableEnPanel({ activo: false }), false);
  assert.equal(asignableEnPanel({ activo: false, ventaInterna: true, archivadoEn: '2026-12-01T00:00:00Z' }), false);
  assert.equal(asignableEnPanel({ activo: true, archivadoEn: '2026-12-01T00:00:00Z' }), false);
});
