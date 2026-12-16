import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esErrorDeVersion, tocaRecargar } from './error-de-version.ts';

test('reconoce el trozo que ya no existe, en Safari, Chrome y Turbopack', () => {
  for (const e of [
    { name: 'ChunkLoadError', message: 'Loading chunk 812 failed.' },
    { name: 'TypeError', message: 'Importing a module script failed.' },
    { name: 'TypeError', message: 'Failed to fetch dynamically imported module: https://x/_next/a.js' },
    { name: 'Error', message: 'Failed to load chunk /_next/static/chunks/a.js' },
  ]) assert.equal(esErrorDeVersion(e), true, e.message);
});

test('un fallo cualquiera no recarga la app', () => {
  assert.equal(esErrorDeVersion({ name: 'TypeError', message: "Cannot read properties of null (reading 'nombre')" }), false);
  assert.equal(esErrorDeVersion({ name: 'Error', message: 'Failed to fetch' }), false);
  assert.equal(esErrorDeVersion(null), false);
});

test('una sola recarga automática por minuto', () => {
  assert.equal(tocaRecargar(null, 1_000_000), true);
  assert.equal(tocaRecargar('990000', 1_000_000), false);
  assert.equal(tocaRecargar('900000', 1_000_000), true);
});
