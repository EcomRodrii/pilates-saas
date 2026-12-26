import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buzonDe } from './buzon.ts';

test('«Abrir Gmail» sale del dominio del email, sin mirar mayúsculas ni espacios', () => {
  assert.equal(buzonDe(' Alba@Gmail.com ')?.nombre, 'Gmail');
  assert.equal(buzonDe('alba@hotmail.es')?.nombre, 'Outlook');
  assert.equal(buzonDe('alba@yahoo.es')?.nombre, 'Yahoo');
  assert.equal(buzonDe('alba@icloud.com')?.nombre, 'iCloud');
});

test('en un dominio propio, o a medio escribir, no se ofrece ningún buzón', () => {
  for (const email of ['hola@miestudio.es', 'alba', 'alba@', '', 'alba@constructor']) assert.equal(buzonDe(email), null, email);
});
