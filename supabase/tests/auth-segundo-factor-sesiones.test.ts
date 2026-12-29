// Qué les pasa a las demás sesiones de una cuenta cuando verifica su segundo factor (29-dic-2026). Lo decide
// Supabase Auth, no nuestro código: este test lo fija contra el GoTrue de verdad del job `calidad-rls`, porque de
// ello depende que la app pida el código de la app de autenticación (components/student/acceso/SegundoPaso.tsx).
// Cuentas ficticias, creadas y borradas aquí.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { clienteAdminLocal } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();

/** RFC 6238: el código de 6 cifras que enseñaría la app de autenticación. */
function totp(base32: string): string {
  const bits = [...base32.replace(/=+$/, '')].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const clave = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const h = createHmac('sha1', clave).update(contador).digest();
  const i = h[h.length - 1] & 0x0f;
  return String((h.readUInt32BE(i) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

const nivel = async (c: SupabaseClient) => (await c.auth.mfa.getAuthenticatorAssuranceLevel()).data?.currentLevel;

test('verificar el segundo factor borra las sesiones aal1; la que lo pasó (aal2) sobrevive, renueva y se cierra a mano', async () => {
  const email = `doble-factor-${randomUUID()}@example.com`;
  const password = `Aa1!${randomUUID()}`;
  const { data: creada, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ok(!error, error?.message);
  const entrar = async () => {
    const c = createClient(process.env.SUPABASE_LOCAL_URL!, process.env.SUPABASE_LOCAL_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
    const r = await c.auth.signInWithPassword({ email, password });
    assert.ok(!r.error, r.error?.message);
    return c;
  };
  try {
    const alta = await entrar();
    const factor = await alta.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Tentare' });
    assert.ok(!factor.error, factor.error?.message);
    const { id: factorId, totp: { secret } } = factor.data!;
    const verificar = async (c: SupabaseClient, code = totp(secret)) => (await c.auth.mfa.challengeAndVerify({ factorId, code })).error;
    assert.equal(await verificar(alta), null);

    // La app del móvil: una que solo puso la contraseña (aal1) y otra que además escribió el código (aal2).
    const movilSinPaso = await entrar();
    const movil = await entrar();
    assert.equal(await verificar(movil), null);
    // Verificar desde el móvil ya se lleva a la otra aal1.
    const primera = await movilSinPaso.auth.refreshSession();
    assert.equal(primera.error?.code, 'refresh_token_not_found', primera.error?.message ?? 'la sesión aal1 debería haberse borrado');

    const movilConfiado = await entrar();
    // Un código mal o dejar la pantalla a medias no toca a nadie.
    const web = await entrar();
    assert.ok(await verificar(web, totp(secret) === '000000' ? '111111' : '000000'));
    assert.equal(await nivel(web), 'aal1');
    assert.equal((await movilConfiado.auth.refreshSession()).error, null);

    // La web verifica: cae la aal1 del móvil, sigue la aal2.
    assert.equal(await verificar(web), null);
    const caida = await movilConfiado.auth.refreshSession();
    assert.equal(caida.error?.code, 'refresh_token_not_found', caida.error?.message);

    // El otro dispositivo `aal2` (el móvil) no se ha tocado. Reanudar y rotar dos veces: token nuevo cada vez y sigue en aal2, sin volver a pedir nada.
    const antes = (await movil.auth.getSession()).data.session!.refresh_token;
    for (let i = 0; i < 2; i++) {
      const r = await movil.auth.refreshSession();
      assert.equal(r.error, null, r.error?.message);
    }
    assert.notEqual((await movil.auth.getSession()).data.session!.refresh_token, antes);
    assert.equal(await nivel(movil), 'aal2');

    // Cerrar sesión a mano la termina, y no la resucita nadie.
    const { data: { session } } = await movil.auth.getSession();
    assert.equal((await movil.auth.signOut({ scope: 'local' })).error, null);
    const cerrada = await movil.auth.refreshSession({ refresh_token: session!.refresh_token });
    assert.equal(cerrada.error?.code, 'refresh_token_not_found', cerrada.error?.message);
    assert.equal((await web.auth.refreshSession()).error, null);
  } finally {
    await admin.auth.admin.deleteUser(creada!.user!.id).catch(() => {});
  }
});
