import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Next 16.3 renombró `unstable_retry` a `retry`: con el nombre viejo, «Reintentar» llamaba a `undefined`.
test('el último cortafuegos usa la prop `retry` que entrega Next', () => {
  const codigo = readFileSync(new URL('../app/global-error.tsx', import.meta.url), 'utf8');
  assert.match(codigo, /onClick=\{\(\) => retry\(\)\}/);
  assert.doesNotMatch(codigo, /unstable_retry/);
});
