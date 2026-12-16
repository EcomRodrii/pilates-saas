import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DIAS_ENLACE, firmarEnlaceAmiga, leerEnlaceAmiga } from './amigas-enlace.ts';

process.env.OAUTH_STATE_SECRET ??= 'secreto-de-prueba';

test('el enlace solo vale en su estudio, sin tocar y sin caducar', () => {
  const codigo = firmarEnlaceAmiga('estudio-a', 'soc-1', 1000);
  assert.equal(leerEnlaceAmiga(codigo, 'estudio-a', 2000), 'soc-1');
  assert.equal(leerEnlaceAmiga(codigo, 'estudio-b', 2000), null);
  assert.equal(leerEnlaceAmiga(`${codigo}x`, 'estudio-a', 2000), null);
  assert.equal(leerEnlaceAmiga(codigo, 'estudio-a', 1000 + (DIAS_ENLACE + 1) * 86_400_000), null);
  assert.equal(leerEnlaceAmiga('basura', 'estudio-a'), null);
});
