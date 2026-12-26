import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  INICIO_MANAGER, RUTA_KIOSCO, esDeManager, esRutaDeManager, guardarVueltaAManager, recogerVueltaAManager, seVeConElKiosco,
} from './rutas.ts';

test('el login solo devuelve a pantallas de Manager, nunca fuera ni con trucos', () => {
  for (const ok of [INICIO_MANAGER, '/manager/agenda', '/manager/clase/0b6f1c1e-1d2a-4c55-9a51-3c1f0a7e2b11', '/manager/mas', '/manager/por-aprobar']) {
    assert.equal(esRutaDeManager(ok), true, ok);
  }
  for (const no of [
    null, undefined, '', '/manager', '/manager/', '//manager/hoy', '/manager/../dashboard', '/manager/hoy?x=1',
    '/manager/hoy#a', 'https://evil.test/manager/hoy', '/manager/HOY', '/manager/clase/a/b', '/manager/hoy\\evil', '/manager/-hoy', '/manager/por--aprobar', '/dashboard',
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

test('en Manager no se carga el estudio entero del panel, y fuera de Manager sí', () => {
  for (const r of ['/manager', '/manager/hoy', '/manager/clase/s-1']) assert.equal(esDeManager(r), true, r);
  for (const r of ['/', '/dashboard', '/manager-app', '/app/gestion', '/portal/centro']) assert.equal(esDeManager(r), false, r);
});

test('Google y Apple devuelven a la pantalla de Manager de la que se salió, una sola vez y durante 15 minutos', () => {
  const m = new Map<string, string>();
  const pestana = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
  guardarVueltaAManager('/manager/agenda', 0, pestana);
  assert.equal(recogerVueltaAManager(60_000, pestana), '/manager/agenda');
  assert.equal(recogerVueltaAManager(60_000, pestana), null, 'de un solo uso');

  guardarVueltaAManager(INICIO_MANAGER, 0, pestana);
  assert.equal(recogerVueltaAManager(16 * 60_000, pestana), null, 'caducada');

  // Quien entra después al panel en la misma pestaña no acaba en Manager.
  guardarVueltaAManager(INICIO_MANAGER, 0, pestana);
  guardarVueltaAManager(null, 0, pestana);
  assert.equal(recogerVueltaAManager(0, pestana), null, 'sin destino, no queda nada');

  for (const mala of ['https://evil.test/manager/hoy', '/dashboard', '/manager/../dashboard']) {
    guardarVueltaAManager(mala, 0, pestana);
    assert.equal(recogerVueltaAManager(0, pestana), null, mala);
  }
  m.set('tentare:manager-vuelta-oauth', JSON.stringify({ ruta: '//evil.test', guardado: 0 }));
  assert.equal(recogerVueltaAManager(0, pestana), null, 'manipulada');
});
