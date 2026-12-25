import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// `public/sw.js` de verdad, con una red y una caché de mentira: qué guarda y qué devuelve sin conexión.
// La caché de mentira guarda lo que le pongan: así una vuelta a cachear páginas falla aquí.
const ORIGEN = 'https://x.test';
const FUENTE = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');

function montar(claves: string[] = []) {
  const borradas: string[] = [];
  const guardado = new Map<string, string>([[`${ORIGEN}/portal/offline`, 'sin conexión']]);
  const oyentes: Record<string, (e: unknown) => void> = {};
  const red = { caida: false };
  const clave = (p: string | { url: string }) => new URL(typeof p === 'string' ? p : p.url, ORIGEN).href;
  const caches = {
    keys: async () => claves,
    delete: async (k: string) => { borradas.push(k); },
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
    self: { location: { origin: ORIGEN }, clients: { claim: async () => {} }, addEventListener: (t: string, f: (e: unknown) => void) => { oyentes[t] = f; } },
  });
  /** `undefined` = el SW no interviene. */
  async function pedir(ruta: string, { method = 'GET', mode = 'navigate' } = {}) {
    let respuesta: Promise<unknown> | undefined;
    oyentes.fetch({
      request: { url: new URL(ruta, ORIGEN).href, method, mode, headers: { has: () => false } },
      respondWith: (p: Promise<unknown>) => { respuesta = p; },
    });
    const r = await respuesta;
    await new Promise((ok) => setImmediate(ok));
    return r;
  }
  async function activar() {
    let espera: Promise<unknown> | undefined;
    oyentes.activate({ waitUntil: (p: Promise<unknown>) => { espera = p; } });
    await espera;
  }
  return { pedir, activar, borradas, guardado, red };
}

const soloOffline = [`${ORIGEN}/portal/offline`];

test('solo interviene en las navegaciones de la app de la alumna', async () => {
  const { pedir } = montar();
  assert.equal(await pedir('/api/portal/reservas'), undefined);
  assert.equal(await pedir('/portal/ana', { method: 'POST' }), undefined);
  assert.equal(await pedir('https://otro.test/portal/ana'), undefined);
  assert.equal(await pedir('/dashboard'), undefined);
  // Ni datos de página (RSC) ni ficheros: van a la red tal cual.
  assert.equal(await pedir('/portal/ana/perfil?_rsc=1', { mode: 'cors' }), undefined);
});

test('no guarda ninguna página: tras cambiar de sesión o perder el pase, sin red no hay nada que enseñar', async () => {
  const { pedir, guardado, red } = montar();
  for (const ruta of ['/portal/ana', '/portal/ana/perfil', '/portal/anabel?code=x']) {
    assert.equal((await pedir(ruta) as { cuerpo: string }).cuerpo, `página ${new URL(ruta, ORIGEN).pathname}`);
  }
  assert.deepEqual([...guardado.keys()], soloOffline);
  red.caida = true;
  for (const ruta of ['/portal/ana', '/portal/ana/perfil', '/portal/anabel']) {
    assert.equal(await pedir(ruta), 'sin conexión');
  }
});

test('al activarse borra lo que guardaron las versiones anteriores', async () => {
  const { activar, borradas } = montar(['tentare-student-v1', 'tentare-student-v2']);
  await activar();
  assert.deepEqual(borradas, ['tentare-student-v1']);
});
