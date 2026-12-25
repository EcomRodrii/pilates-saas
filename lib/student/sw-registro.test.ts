import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registroDelEstudio, scopeDe } from './sw-registro.ts';

// El navegador: `getRegistration(url)` devuelve el registro de scope MÁS LARGO que sea prefijo de la URL.
function contenedor(...scopes: string[]) {
  return {
    getRegistration: async (url?: string | URL) => scopes
      .filter((s) => String(url).startsWith(s))
      .sort((a, b) => b.length - a.length)
      .map((s) => ({ scope: `https://x.test${s}` }) as ServiceWorkerRegistration)[0],
  };
}

test('el registro de la portada de «ana» no se le da a «anabel»', async () => {
  const sw = contenedor('/portal/ana/', '/portal/ana');
  assert.equal((await registroDelEstudio(sw, 'ana'))?.scope, 'https://x.test/portal/ana/');
  assert.equal(await registroDelEstudio(sw, 'anabel'), undefined);
});

test('cada estudio encuentra el suyo aunque convivan', async () => {
  const sw = contenedor('/portal/ana', '/portal/ana/', '/portal/anabel', '/portal/anabel/');
  for (const slug of ['ana', 'anabel']) {
    assert.equal((await registroDelEstudio(sw, slug))?.scope, `https://x.test${scopeDe(slug)}`);
  }
});
