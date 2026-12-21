import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filaAccesoBancario, registrarAccesoBancario } from './acceso-bancario.ts';

const base = { studioId: 's1', userId: 'u1', rol: 'PROPIETARIO', operacion: 'DESCIFRADO', objeto: 'MANDATO_SEPA', cantidad: 3, finalidad: ' generar la remesa SEPA ', origen: 'api/x' } as const;

test('la fila lleva quién, dónde, qué y para qué, y nada bancario', () => {
  const f = filaAccesoBancario(base);
  assert.deepEqual(Object.keys(f).sort(), ['cantidad', 'finalidad', 'objeto', 'objeto_id', 'operacion', 'origen', 'rol', 'studio_id', 'user_id']);
  assert.equal(f.finalidad, 'generar la remesa SEPA');
});

test('el registro estricto devuelve false si la base falla (y quien llama no entrega el dato)', async () => {
  const falla = { from: () => ({ insert: async () => ({ error: { code: 'XX000' } }) }) } as never;
  const lanza = { from: () => ({ insert: async () => { throw new Error('red'); } }) } as never;
  const bien = { from: () => ({ insert: async () => ({ error: null }) }) } as never;
  assert.equal(await registrarAccesoBancario(falla, base), false);
  assert.equal(await registrarAccesoBancario(lanza, base), false);
  assert.equal(await registrarAccesoBancario(bien, base), true);
});
