import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abrirPuertaKisi } from './kisi.ts';

// La red va simulada: esta prueba nunca abre una puerta.
const conRed = async (respuesta: () => Response, cuerpo: (llamadas: { url: string; method?: string }[]) => Promise<void>) => {
  const original = globalThis.fetch;
  const llamadas: { url: string; method?: string }[] = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    llamadas.push({ url: String(url), method: init?.method });
    return respuesta();
  }) as typeof fetch;
  try { await cuerpo(llamadas); } finally { globalThis.fetch = original; }
};

test('abrir: pide el desbloqueo de ESA cerradura y solo da «ok» si Kisi lo acepta', async () => {
  await conRed(() => new Response('{}', { status: 200 }), async (llamadas) => {
    assert.deepEqual(await abrirPuertaKisi({ apiKey: 'clave-inventada' }, '12/3'), { ok: true });
    assert.deepEqual(llamadas, [{ url: 'https://api.kisi.io/locks/12%2F3/unlock', method: 'POST' }]);
  });
  await conRed(() => new Response(JSON.stringify({ error: 'sin permiso' }), { status: 403 }), async () => {
    assert.deepEqual(await abrirPuertaKisi({ apiKey: 'clave-inventada' }, '1'), { ok: false, error: 'sin permiso' });
  });
});
