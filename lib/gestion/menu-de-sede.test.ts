import { test } from 'node:test';
import assert from 'node:assert/strict';
import { delaSede, lectorDeMenu, type Dependencias, type MenuGuardado } from './menu-de-sede.ts';

function mundo() {
  const guardado = new Map<string, string>();
  // La petición de verdad guarda en memoria lo último leído: si no se olvida al cambiar de sede, contesta lo de la otra.
  let memoria: MenuGuardado | null = null;
  const m = { servidor: { ocultos: ['/cobros'] } as MenuGuardado | 'sin-red' };
  const d: Dependencias = {
    pedir: async () => {
      if (memoria) return memoria;
      if (m.servidor === 'sin-red') throw new Error('sin red');
      memoria = m.servidor;
      return memoria;
    },
    olvidar: () => { memoria = null; },
    almacen: { getItem: (k) => guardado.get(k) ?? null, setItem: (k, v) => { guardado.set(k, v); } },
  };
  return { m, d };
}

test('al cambiar de sede sin recargar se pide el menú de la nueva, no el que quedó en memoria', async () => {
  const { m, d } = mundo();
  const leer = lectorDeMenu();
  assert.deepEqual((await leer('a', d)).ocultos, ['/cobros']);
  m.servidor = { ocultos: ['/informes'] };
  assert.deepEqual((await leer('b', d)).ocultos, ['/informes']);
});

test('un fallo de red no hace reaparecer lo oculto, y nunca presta lo de otra sede', async () => {
  const { m, d } = mundo();
  await lectorDeMenu()('a', d);
  m.servidor = 'sin-red';
  d.olvidar();
  const leer = lectorDeMenu();
  assert.deepEqual((await leer('a', d)).ocultos, ['/cobros']);
  assert.deepEqual(await leer('b', d), {});
  assert.deepEqual(await leer('a', { ...d, almacen: null }), {});
});

test('lo leído de una sede no se pinta en otra mientras llega el suyo', () => {
  const leido = { studioId: 'a', layout: { ocultos: ['/cobros'] } };
  assert.deepEqual(delaSede(leido, 'a'), leido.layout);
  assert.equal(delaSede(leido, 'b'), null);
});
