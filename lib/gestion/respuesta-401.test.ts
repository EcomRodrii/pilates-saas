import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pedirSinExpulsar, sesionViva } from './respuesta-401.ts';

const respuestas = (...estados: number[]) => {
  let n = 0;
  return { pedir: async () => new Response('{}', { status: estados[Math.min(n++, estados.length - 1)] }), veces: () => n };
};
const dentro = async () => true;
const fuera = async () => false;
const vale = async () => false;

test('con la sesión viva, un 401 suelto se repite y nadie se entera', async () => {
  const r = respuestas(401, 200);
  assert.equal((await pedirSinExpulsar(r.pedir, dentro, vale)).status, 200);
  assert.equal(r.veces(), 2);
});

test('con la sesión viva, un 401 que insiste es un fallo del servidor, no una sesión caducada', async () => {
  const r = respuestas(401);
  const res = await pedirSinExpulsar(r.pedir, dentro, vale);
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), {});
  assert.equal(r.veces(), 2, 'una repetición, no un bucle');
});

test('la sesión se cerró desde otro sitio: el token aún parece bueno, pero se entrega el 401 y no un «Reintentar» eterno', async () => {
  const r = respuestas(401);
  assert.equal((await pedirSinExpulsar(r.pedir, dentro, async () => true)).status, 401);
  assert.equal(r.veces(), 2);
});

test('con la sesión caducada de verdad, el 401 llega tal cual y no se repite', async () => {
  const r = respuestas(401);
  assert.equal((await pedirSinExpulsar(r.pedir, fuera, vale)).status, 401);
  assert.equal(r.veces(), 1);
});

test('lo que no es un 401 no se repite ni pregunta por la sesión: una escritura rechazada no se manda dos veces', async () => {
  for (const estado of [200, 402, 403, 409, 422, 429, 500, 503]) {
    const r = respuestas(estado);
    const res = await pedirSinExpulsar(r.pedir, async () => { throw new Error('no debe preguntar'); }, vale);
    assert.equal(res.status, estado);
    assert.equal(r.veces(), 1);
  }
});

test('solo un «no» del servidor da la sesión por perdida', () => {
  assert.deepEqual((['ok', 'sin-red', 'error'] as const).map(sesionViva), [true, true, true]);
  assert.deepEqual((['sin-sesion', 'sin-acceso', 'doble-factor'] as const).map(sesionViva), [false, false, false]);
});
