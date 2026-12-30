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
  // Se buscan los datos enteros en los bytes: un trozo de tres letras puede salir por azar en el base64.
  const bytes = Buffer.from(cifrado, 'base64');
  for (const dato of [JSON.stringify(fila), 'Ana Pérez', 'ana@example.com']) {
    assert.ok(!bytes.includes(dato), dato);
  }
  assert.deepEqual(await servicio.decrypt(cifrado), fila);
});

test('con otra clave no se descifra', async () => {
  const cifrado = await new LibSodiumEncryptionService(['k-de-prueba']).encrypt({ a: 1 });
  await assert.rejects(new LibSodiumEncryptionService(['otra']).decrypt(cifrado));
});

test('un resultado manipulado no se descifra', async () => {
  const servicio = new LibSodiumEncryptionService(['k-de-prueba']);
  const bytes = Buffer.from(await servicio.encrypt({ a: 1 }), 'base64');
  bytes[bytes.length - 1] ^= 1;
  await assert.rejects(servicio.decrypt(bytes.toString('base64')));
});

test('con la clave anterior como respaldo se descifra lo cifrado con ella', async () => {
  const vieja = new LibSodiumEncryptionService(['vieja']);
  const cifrado = await vieja.encrypt({ a: 1 });
  const nueva = new LibSodiumEncryptionService(['nueva', 'vieja']);
  assert.deepEqual(await nueva.decrypt(cifrado), { a: 1 });
});
