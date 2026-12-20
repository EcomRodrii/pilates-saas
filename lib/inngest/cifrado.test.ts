import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LibSodiumEncryptionService } from '@inngest/middleware-encryption/strategies/libSodium';
import { middlewareCifradoInngest } from './client.ts';

test('sin clave no se registra ningún middleware (comportamiento anterior)', () => {
  assert.deepEqual(middlewareCifradoInngest({} as NodeJS.ProcessEnv), []);
  assert.deepEqual(middlewareCifradoInngest({ INNGEST_ENCRYPTION_KEY: '   ' } as NodeJS.ProcessEnv), []);
});

test('con clave se registra el middleware de cifrado', () => {
  const mw = middlewareCifradoInngest({ INNGEST_ENCRYPTION_KEY: 'k-de-prueba' } as NodeJS.ProcessEnv);
  assert.equal(mw.length, 1);
});

test('el servicio cifra de verdad: el resultado no contiene el dato y descifra con la clave', async () => {
  const servicio = new LibSodiumEncryptionService(['k-de-prueba']);
  const fila = { socios: [{ nombre: 'Ana Pérez', email: 'ana@example.com' }] };
  const cifrado = await servicio.encrypt(fila);
  assert.equal(typeof cifrado, 'string');
  assert.ok(!cifrado.includes('Ana'));
  assert.ok(!cifrado.includes('example.com'));
  assert.deepEqual(await servicio.decrypt(cifrado), fila);
});

test('con la clave anterior como respaldo se descifra lo cifrado con ella', async () => {
  const vieja = new LibSodiumEncryptionService(['vieja']);
  const cifrado = await vieja.encrypt({ a: 1 });
  const nueva = new LibSodiumEncryptionService(['nueva', 'vieja']);
  assert.deepEqual(await nueva.decrypt(cifrado), { a: 1 });
});
