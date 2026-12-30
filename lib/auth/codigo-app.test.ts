import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verificarCodigoApp } from './codigo-app.ts';

const cliente = (totp: { id: string; status: string; friendly_name: string }[]) => {
  const retados: string[] = [];
  const auth = {
    mfa: {
      listFactors: async () => ({ data: { totp }, error: null }),
      challenge: async ({ factorId }: { factorId: string }) => { retados.push(factorId); return { data: { id: 'reto' }, error: null }; },
      verify: async () => ({ error: null }),
    },
    refreshSession: async () => ({ error: null }),
  };
  return { auth: auth as unknown as Parameters<typeof verificarCodigoApp>[0], retados };
};
const interno = { id: 'interno', status: 'verified', friendly_name: 'Tentare Internal' };
const cuenta = { id: 'cuenta', status: 'verified', friendly_name: 'Tentare' };

test('con los dos factores se pide el de la cuenta, no el de la zona interna', async () => {
  const c = cliente([interno, cuenta]);
  assert.deepEqual(await verificarCodigoApp(c.auth, '123456'), { ok: true });
  assert.deepEqual(c.retados, ['cuenta']);
});

test('con solo el de la zona interna, ese', async () => {
  const c = cliente([interno]);
  await verificarCodigoApp(c.auth, '123456');
  assert.deepEqual(c.retados, ['interno']);
});
