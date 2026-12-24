import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// `public/sw.js` de verdad, con una red y una caché de mentira: qué guarda y qué devuelve sin conexión.
const ORIGEN = 'https://x.test';
const FUENTE = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');

function montar() {
  const guardado = new Map<string, string>([[`${ORIGEN}/portal/offline`, 'sin conexión']]);
  const oyentes: Record<string, (e: unknown) => void> = {};
  const red = { caida: false };
  const clave = (p: string | { url: string }) => new URL(typeof p === 'string' ? p : p.url, ORIGEN).href;
  const caches = {
    open: async () => ({ put: async (p: { url: string }, r: { cuerpo: string }) => { guardado.set(clave(p), r.cuerpo); } }),
    match: async (p: string | { url: string }) => guardado.get(clave(p)),
  };
  vm.runInNewContext(FUENTE, {
    URL, caches,
    Response: { error: () => 'error' },
    fetch: async (p: { url: string }) => {
      if (red.caida) throw new Error('sin red');
      const cuerpo = `página ${new URL(p.url).pathname}`;
      return { ok: true, status: 200, cuerpo, clone: () => ({ cuerpo }) };
    },
    self: { location: { origin: ORIGEN }, addEventListener: (t: string, f: (e: unknown) => void) => { oyentes[t] = f; } },
  });
  /** `undefined` = el SW no interviene. */
  async function pedir(ruta: string, { method = 'GET', auth = false, mode = 'navigate' } = {}) {
    let respuesta: Promise<unknown> | undefined;
    oyentes.fetch({
      request: { url: new URL(ruta, ORIGEN).href, method, mode, headers: { has: (h: string) => auth && h === 'authorization' } },
      respondWith: (p: Promise<unknown>) => { respuesta = p; },
    });
    const r = await respuesta;
    await new Promise((ok) => setImmediate(ok));
    return r;
  }
  return { pedir, guardado, red };
}

test('no toca APIs, peticiones con sesión, escrituras, otros orígenes ni el panel', async () => {
  const { pedir, guardado } = montar();
  assert.equal(await pedir('/api/portal/reservas'), undefined);
  assert.equal(await pedir('/portal/ana/perfil', { auth: true }), undefined);
  assert.equal(await pedir('/portal/ana', { method: 'POST' }), undefined);
  assert.equal(await pedir('https://otro.test/portal/ana'), undefined);
  assert.equal(await pedir('/dashboard'), undefined);
  assert.deepEqual([...guardado.keys()], [`${ORIGEN}/portal/offline`]);
});

test('sin red, un estudio nunca recibe la página de otro que comparte prefijo', async () => {
  const { pedir, red } = montar();
  await pedir('/portal/ana');
  red.caida = true;
  assert.equal(await pedir('/portal/ana'), 'página /portal/ana');
  assert.equal(await pedir('/portal/anabel'), 'sin conexión');
  assert.equal(await pedir('/portal/anabel/perfil'), 'sin conexión');
});
