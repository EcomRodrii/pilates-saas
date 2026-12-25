import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esRutaDeManager, INICIO_MANAGER, RUTA_KIOSCO, seVeConElKiosco } from './rutas.ts';

test('el login solo devuelve a pantallas de Manager, nunca fuera ni con trucos', () => {
  for (const ok of [INICIO_MANAGER, '/manager/agenda', '/manager/clase/0b6f1c1e-1d2a-4c55-9a51-3c1f0a7e2b11', '/manager/mas']) {
    assert.equal(esRutaDeManager(ok), true, ok);
  }
  for (const no of [
    null, undefined, '', '/manager', '/manager/', '//manager/hoy', '/manager/../dashboard', '/manager/hoy?x=1',
    '/manager/hoy#a', 'https://evil.test/manager/hoy', '/manager/HOY', '/manager/clase/a/b', '/manager/hoy\\evil', '/dashboard',
  ]) {
    assert.equal(esRutaDeManager(no), false, String(no));
  }
});

test('con el kiosco encendido solo se ven Manager y la entrada', () => {
  for (const si of [RUTA_KIOSCO, INICIO_MANAGER, '/manager', '/login']) assert.equal(seVeConElKiosco(si), true, si);
  for (const no of [null, '/', '/dashboard', '/clientas/x', '/suscripcion', '/verificar-acceso', '/interno', '/managers', '/login/otra']) {
    assert.equal(seVeConElKiosco(no), false, String(no));
  }
});
