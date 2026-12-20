import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { origenDeVisita } from './origen-sesion.ts';

const url = (q: string) => new URLSearchParams(q);

test('origenDeVisita: recuerda el origen mientras la página sigue abierta, por estudio', () => {
  assert.equal(origenDeVisita('estudio-a', url('utm_source=instagram&utm_campaign=navidad')), 'instagram-navidad');
  assert.equal(origenDeVisita('estudio-a', url('sesion=123')), 'instagram-navidad');
  assert.equal(origenDeVisita('estudio-b', url('')), null);
  // Un enlace nuevo con otro origen lo sustituye.
  assert.equal(origenDeVisita('estudio-a', url('ref=web-horario')), 'web-horario');
});

test('el origen nunca se guarda en el dispositivo (sin consentimiento no se puede)', () => {
  const s = readFileSync(join(import.meta.dirname, 'origen-sesion.ts'), 'utf8')
    .replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(s, /sessionStorage|localStorage|document\.cookie/);
});
