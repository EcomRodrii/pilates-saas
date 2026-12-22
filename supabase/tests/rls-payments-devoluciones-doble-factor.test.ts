// `payments_devoluciones`: doble factor, y encima de él el estudio y el rol. Contra Postgres de verdad (job `calidad-rls`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { clienteAdminLocal, crearInstructora, crearStudioConPropietaria, limpiarFixtures, sqlLocal } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();

async function crearFila(studioId: string): Promise<string> {
  const id = randomUUID();
  const { error } = await admin.from('payments_devoluciones').insert({
    id, studio_id: studioId, recibo_id: `rec-${id}`, stripe_account_id: 'acct_test', payment_intent_id: `pi_${id}`,
    importe_centimos: 100, moneda: 'eur', actor_id: randomUUID(),
  });
  assert.ok(!error, error?.message);
  return id;
}

async function ve(cliente: SupabaseClient): Promise<string[]> {
  const { data, error } = await cliente.from('payments_devoluciones').select('id');
  assert.ok(!error, error?.message);
  return (data ?? []).map((f) => f.id as string);
}

async function activarFactor(userId: string) {
  await sql`insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
            values (${randomUUID()}, ${userId}, 'Tentare', 'totp', 'verified', now(), now(), 'JBSWY3DPEHPK3PXP')`;
}

/** La sesión pasa el segundo paso, como la deja el servidor al verificar el código por correo. */
async function pasarSegundoFactor(cliente: SupabaseClient, userId: string) {
  const { data: { session } } = await cliente.auth.getSession();
  assert.ok(session);
  const { session_id } = JSON.parse(Buffer.from(session.access_token.split('.')[1], 'base64url').toString()) as { session_id: string };
  await sql`delete from public.doble_factor_correo_bloqueos where auth_user_id = ${userId}`;
  await sql`insert into public.sesiones_confiadas (session_id, auth_user_id, origen) values (${session_id}, ${userId}, 'correo')`;
}

test('la política restrictiva está puesta, para todas las órdenes y con nivel_acceso_suficiente()', async () => {
  const [p] = await sql<{ permissive: string; cmd: string; qual: string; with_check: string }[]>`
    select permissive, cmd, qual, with_check from pg_policies
     where schemaname = 'public' and tablename = 'payments_devoluciones' and policyname = 'exige_doble_factor'`;
  assert.equal(p?.permissive, 'RESTRICTIVE');
  assert.equal(p.cmd, 'ALL');
  assert.match(p.qual, /nivel_acceso_suficiente/);
  assert.match(p.with_check, /nivel_acceso_suficiente/);
});

test('sin segundo factor no se lee nada; con él, solo lo del propio estudio y solo propietaria o recepción', async () => {
  const a = await crearStudioConPropietaria(admin);
  const b = await crearStudioConPropietaria(admin);
  const equipo = [];
  const usuarios = [a.authUserId];
  try {
    const recepcion = await crearInstructora(admin, a.studioId, 'RECEPCION');
    const manager = await crearInstructora(admin, a.studioId, 'MANAGER');
    const instructora = await crearInstructora(admin, a.studioId, 'INSTRUCTOR');
    equipo.push(recepcion, manager, instructora);
    usuarios.push(...equipo.map((e) => e.authUserId));
    const filaA = await crearFila(a.studioId);
    const filaB = await crearFila(b.studioId);

    // Control: antes de exigirlo, ve la suya. Así el «nada» de abajo no es por el fixture.
    assert.deepEqual(await ve(a.comoPropietaria), [filaA]);
    assert.deepEqual(await ve(b.comoPropietaria), [filaB]);

    const { error } = await admin.from('studios').update({ exigir_doble_factor: true }).eq('id', a.studioId);
    assert.ok(!error, error?.message);

    const sesiones = [
      ['propietaria', a.comoPropietaria, a.authUserId, [filaA]],
      ['recepción', recepcion.comoInstructora, recepcion.authUserId, [filaA]],
      ['manager', manager.comoInstructora, manager.authUserId, []],
      ['instructora', instructora.comoInstructora, instructora.authUserId, []],
    ] as const;

    for (const [quien, cliente] of sesiones) assert.deepEqual(await ve(cliente), [], `${quien}, exigido y sin factor`);
    for (const [quien, cliente, userId] of sesiones) {
      await activarFactor(userId);
      assert.deepEqual(await ve(cliente), [], `${quien}, con factor activado y la sesión sin pasarlo`);
    }
    for (const [quien, cliente, userId, esperado] of sesiones) {
      await pasarSegundoFactor(cliente, userId);
      assert.deepEqual(await ve(cliente), [...esperado], `${quien}, con el segundo factor pasado`);
    }
  } finally {
    await sql`delete from auth.mfa_factors where user_id in ${sql(usuarios)}`;
    for (const e of equipo) {
      await admin.from('instructores').delete().eq('id', e.instructorId);
      await admin.auth.admin.deleteUser(e.authUserId).catch(() => {});
    }
    await limpiarFixtures(admin, [a, b]);
  }
});

test.after(async () => { await sql.end(); });
