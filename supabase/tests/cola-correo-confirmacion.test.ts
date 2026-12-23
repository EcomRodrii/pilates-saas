// La cola del correo de confirmación (migración 20261223200000) contra Postgres real: solo el servidor la toca y el
// cron no llama a nadie sin trabajo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sqlLocal } from '../../lib/db/rls-test-helpers.ts';

const sql = sqlLocal();
test.after(() => sql.end());

test('ni anon ni authenticated pueden tocar la cola', async () => {
  const [p] = await sql<{ rls: boolean; anon: boolean; auth: boolean; servidor: boolean }[]>`
    select c.relrowsecurity as rls,
      has_table_privilege('anon', c.oid, 'select, insert, update, delete') as anon,
      has_table_privilege('authenticated', c.oid, 'select, insert, update, delete') as auth,
      has_table_privilege('service_role', c.oid, 'select, insert, update, delete') as servidor
    from pg_class c where c.oid = 'public.correo_confirmacion_reserva'::regclass`;
  assert.deepEqual({ ...p }, { rls: true, anon: false, auth: false, servidor: true });
});

test('el barrido está programado y solo llama si hay algo pendiente', async () => {
  const [{ hay }] = await sql<{ hay: boolean }[]>`select to_regclass('cron.job') is not null as hay`;
  if (!hay) return;
  const [job] = await sql<{ command: string }[]>`select command from cron.job where jobname = 'correo-confirmacion-reserva'`;
  assert.match(job.command, /api\/cron\/correo-confirmacion/);
  assert.match(job.command, /where exists \([\s\S]*estado = 'PENDIENTE' and c\.proximo_intento_en <= now\(\)/);
});
