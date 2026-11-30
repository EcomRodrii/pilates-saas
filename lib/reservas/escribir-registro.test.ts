import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escribirRegistro } from './escribir-registro.ts';

type Error = { message: string; code?: string } | null;

/** Una escritura que va contestando lo que se le diga, y cuenta las veces que la llaman. */
function base(...respuestas: Error[]) {
  let llamadas = 0;
  return {
    escribir: async () => ({ error: respuestas[llamadas++] ?? null }),
    get llamadas() { return llamadas; },
  };
}

const CORTE = { message: 'TypeError: fetch failed' };

test('si va bien, escribe una sola vez', async () => {
  const b = base(null);
  assert.equal(await escribirRegistro(b.escribir, 0), null);
  assert.equal(b.llamadas, 1);
});

test('un corte suelto se reintenta y no avisa', async () => {
  const b = base(CORTE, null);
  assert.equal(await escribirRegistro(b.escribir, 0), null);
  assert.equal(b.llamadas, 2);
});

test('si la primera sí llegó, el «ya existe» del reintento no es un error', async () => {
  const b = base(CORTE, { message: 'duplicate key value violates unique constraint', code: '23505' });
  assert.equal(await escribirRegistro(b.escribir, 0), null);
  assert.equal(b.llamadas, 2);
});

test('sin conexión las dos veces, se deja estar tras dos intentos', async () => {
  const b = base(CORTE, CORTE, CORTE);
  assert.equal(await escribirRegistro(b.escribir, 0), null);
  assert.equal(b.llamadas, 2);
});

test('un error de verdad avisa sin reintentar', async () => {
  const roto = { message: 'violates check constraint "intentos_reserva_fallidos_motivo_check"', code: '23514' };
  const b = base(roto);
  assert.deepEqual(await escribirRegistro(b.escribir, 0), roto);
  assert.equal(b.llamadas, 1);
});

test('un error de verdad que sale en el reintento también avisa', async () => {
  const roto = { message: 'permission denied', code: '42501' };
  const b = base(CORTE, roto);
  assert.deepEqual(await escribirRegistro(b.escribir, 0), roto);
});
