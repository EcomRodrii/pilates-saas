import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FRESCA_MS, claveFoto, crearCacheFotos, type Firma } from './foto-cache.ts';

const firma = (url: string): Firma => ({ url, expiresIn: 3600 });

function montar() {
  let t = 0;
  let veces = 0;
  const cache = crearCacheFotos(() => t);
  return {
    cache,
    pasar: (ms: number) => { t += ms; },
    veces: () => veces,
    firmar: (f: Firma) => () => { veces++; return Promise.resolve(f); },
  };
}

test('volver a la pantalla no vuelve a firmar, y varias a la vez piden una sola', async () => {
  const m = montar();
  const clave = claveFoto('ana', 'e1', 's1');
  await Promise.all([m.cache.cargar(clave, m.firmar(firma('u1'))), m.cache.cargar(clave, m.firmar(firma('u1')))]);
  await m.cache.cargar(clave, m.firmar(firma('u2')));
  assert.equal(m.veces(), 1);
  assert.equal(m.cache.url(clave), 'u1');
});

test('lo de una persona o un estudio no vale para otro', async () => {
  const m = montar();
  await m.cache.cargar(claveFoto('ana', 'e1', 's1'), m.firmar(firma('u1')));
  assert.equal(m.cache.url(claveFoto('bea', 'e1', 's1')), null);
  assert.equal(m.cache.url(claveFoto('ana', 'e2', 's1')), null);
});

test('pasado el plazo se refresca sin dejar de enseñarla; caducada, no se enseña', async () => {
  const m = montar();
  const clave = claveFoto('ana', 'e1', 's1');
  await m.cache.cargar(clave, m.firmar(firma('u1')));
  m.pasar(FRESCA_MS);
  assert.equal(m.cache.url(clave), 'u1');
  await m.cache.cargar(clave, m.firmar(undefined));
  assert.equal(m.cache.url(clave), 'u1', 'un fallo de red no la quita');
  m.pasar(3600_000);
  assert.equal(m.cache.url(clave), null);
});

test('si el servidor dice que no, deja de enseñarse', async () => {
  const m = montar();
  const clave = claveFoto('ana', 'e1', 's1');
  await m.cache.cargar(clave, m.firmar(firma('u1')));
  m.pasar(FRESCA_MS);
  await m.cache.cargar(clave, m.firmar(null));
  assert.equal(m.cache.url(clave), null);
});

test('vaciar descarta también lo que venía de camino', async () => {
  const m = montar();
  const clave = claveFoto('ana', 'e1', 's1');
  let soltar: (f: Firma) => void = () => {};
  const vuelo = m.cache.cargar(clave, () => new Promise<Firma>((r) => { soltar = r; }));
  m.cache.olvidarTodo();
  soltar(firma('vieja'));
  await vuelo;
  assert.equal(m.cache.url(clave), null);
});
