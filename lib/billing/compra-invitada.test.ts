import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { SupabaseClient } from '@supabase/supabase-js';
import { anotarCobroInvitada, registrarCompraInvitada } from './compra-invitada.ts';

// Base de mentira: una tabla en memoria con la clave (studio_id, clave).
function base(falla = false) {
  const filas = new Map<string, Record<string, unknown>>();
  const admin = { from: () => ({
    upsert: async (f: Record<string, unknown>) => {
      if (falla) return { error: { message: 'caída' } };
      filas.set(`${f.studio_id}|${f.clave}`, { ...f });
      return { error: null };
    },
    update: (cambios: Record<string, unknown>) => ({ eq: (_a: string, s: string) => ({ eq: async (_b: string, k: string) => {
      Object.assign(filas.get(`${s}|${k}`)!, cambios);
      return { error: null };
    } }) }),
  }) } as unknown as SupabaseClient;
  return { admin, filas };
}

const intento = { studioId: 'e1', email: ' Ana@Example.test ', clave: 'k1' };

test('reintentar no duplica, no guarda el correo y olvida la referencia anterior', async () => {
  const { admin, filas } = base();
  assert.equal(await registrarCompraInvitada(admin, intento), true);
  await anotarCobroInvitada(admin, { studioId: 'e1', clave: 'k1', referencia: 'cs_test_abc' });
  assert.equal([...filas.values()][0].recibo_id, 'rec-web-abc');
  await registrarCompraInvitada(admin, intento);
  assert.equal(filas.size, 1);
  assert.equal([...filas.values()][0].referencia, null);
  assert.ok(!JSON.stringify([...filas.values()]).toLowerCase().includes('example'));
});

test('si no se puede guardar, lo dice (y entonces no se crea el pago)', async () => {
  assert.equal(await registrarCompraInvitada(base(true).admin, intento), false);
});

// Las dos rutas anotan ANTES de crear lo que se puede cobrar, y sin anotación contestan 503.
for (const [ruta, crear] of [
  ['app/api/public/checkout-embebido/route.ts', 'stripe.paymentIntents.create('],
  ['app/api/stripe/checkout/route.ts', 'stripe.checkout.sessions.create(parametrosSesion'],
]) {
  test(`${ruta}: registra antes de crear el pago`, () => {
    const codigo = readFileSync(ruta, 'utf8').replace(/^\s*\/\/.*$/gm, '');
    const registro = codigo.indexOf('!await registrarCompraInvitada(');
    assert.ok(registro > 0 && registro < codigo.indexOf(crear));
    assert.match(codigo.slice(registro, registro + 600), /ERROR_SIN_REGISTRO[^\n]*503/);
  });
}
