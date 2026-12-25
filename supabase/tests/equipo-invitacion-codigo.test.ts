// El paso previo al código de una invitación de equipo, contra GoTrue local: lo que se da por hecho de
// GoTrue (la contraseña nueva sustituye a la anterior, y un alta posterior no la cambia) se comprueba
// aquí y no con dobles.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { clienteAdminLocal } from '../../lib/db/rls-test-helpers.ts';
import { depsDeGoTrue, prepararCuentaParaCodigo } from '../../lib/equipo/preparar-acceso.ts';

const admin = clienteAdminLocal();
const deps = depsDeGoTrue(admin);
const cuentas: string[] = [];

after(async () => {
  for (const id of cuentas) await admin.auth.admin.deleteUser(id).catch(() => {});
});

function anonimo() {
  const url = process.env.SUPABASE_LOCAL_URL;
  const clave = process.env.SUPABASE_LOCAL_ANON_KEY;
  assert.ok(url && clave, 'faltan SUPABASE_LOCAL_URL / SUPABASE_LOCAL_ANON_KEY (job calidad-rls)');
  return createClient(url, clave, { auth: { persistSession: false, autoRefreshToken: false } });
}

const correo = () => `equipo-${randomUUID()}@rls-test.invalid`;
const PREVIA = 'Clave-Previa-1234';
const POSTERIOR = 'Clave-Posterior-5678';

// Lo que hace el código al escribirlo: confirmar el correo.
async function confirmar(id: string) {
  assert.ifError((await admin.auth.admin.updateUserById(id, { email_confirm: true })).error);
}
const entra = async (email: string, password: string) => !(await anonimo().auth.signInWithPassword({ email, password })).error;

test('una cuenta sin confirmar no conserva la contraseña que tuviera', async () => {
  const email = correo();
  const alta = await anonimo().auth.signUp({ email, password: PREVIA });
  assert.ifError(alta.error);
  cuentas.push(alta.data.user!.id);

  await prepararCuentaParaCodigo(deps, email);
  await confirmar(alta.data.user!.id);

  assert.equal(await entra(email, PREVIA), false);
});

test('sin cuenta: se crea, y un alta posterior no le pone contraseña', async () => {
  const email = correo();
  await prepararCuentaParaCodigo(deps, email);
  const id = await deps.buscarCuenta(email);
  assert.ok(id);
  cuentas.push(id);
  assert.equal(await deps.estaConfirmada(id), false);

  await anonimo().auth.signUp({ email, password: POSTERIOR });
  await confirmar(id);

  assert.equal(await entra(email, POSTERIOR), false);
});

test('una cuenta confirmada conserva la suya', async () => {
  const email = correo();
  const { data, error } = await admin.auth.admin.createUser({ email, password: PREVIA, email_confirm: true });
  assert.ifError(error);
  cuentas.push(data.user!.id);

  await prepararCuentaParaCodigo(deps, email);

  assert.equal(await entra(email, PREVIA), true);
});
