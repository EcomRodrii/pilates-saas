import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emailsDeIds } from './rebotes-ids.ts';

test('emailsDeIds reconstruye los emails normalizados solo de los ids dados', () => {
  const socias = [
    { id: 'a', email: ' Ana@Ejemplo.com ' },
    { id: 'b', email: 'b@ejemplo.com' },
    { id: 'c', email: null },
  ];
  const s = emailsDeIds(socias, ['a', 'c']);
  assert.deepEqual([...s], ['ana@ejemplo.com']);
  assert.equal(emailsDeIds(socias, []).size, 0);
});
