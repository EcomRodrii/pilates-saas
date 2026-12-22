import test from 'node:test';
import assert from 'node:assert/strict';
import { cortarAvisosDeOtrasSesiones } from './avisos-otras-sesiones.ts';

function admin(error: unknown = null) {
  const filtros: string[] = [];
  const borrado = {
    neq: (c: string, v: string) => { filtros.push(`${c}!=${v}`); return borrado; },
    then: <T>(ok: (r: { error: unknown }) => T) => Promise.resolve({ error }).then(ok),
  };
  return {
    filtros,
    from: () => ({ delete: () => ({ eq: (c: string, v: string) => ({ or: (f: string) => { filtros.push(`${c}=${v}`, f); return borrado; } }) }) }),
  };
}

test('corta los avisos de las otras sesiones de ESA cuenta y conserva este dispositivo', async () => {
  const a = admin();
  assert.equal(await cortarAvisosDeOtrasSesiones(a, { userId: 'u', sesionId: 's', conservar: 'apns://x' }), true);
  assert.deepEqual(a.filtros, ['user_id=u', 'sesion_id.is.null,sesion_id.neq.s', 'endpoint!=apns://x']);
});

test('sin saber la sesión no borra nada; si la base falla, lo dice', async () => {
  const a = admin();
  assert.equal(await cortarAvisosDeOtrasSesiones(a, { userId: 'u', sesionId: null }), false);
  assert.deepEqual(a.filtros, []);
  assert.equal(await cortarAvisosDeOtrasSesiones(admin(new Error('bd')), { userId: 'u', sesionId: 's' }), false);
});
